/**
 * From parcel to farm: the two fields (requirement F4, assumption A1, decision D4).
 *
 * A farm has 2 fields, one on each of the parcel's two largest farmable soil
 * map units, sized by area share; no field geometry is drawn. Non-farmable
 * units (water, pits, urban land) stay in the parcel's shares but never become
 * a field, so the two fields share the whole parcel between them:
 *
 *   acres_1 = parcel acres x pct_1 / (pct_1 + pct_2), acres_2 = parcel acres - acres_1
 *
 * Acres are rounded to 0.01; field 2 takes the rounding remainder, so the
 * fields always add up to the parcel's acres. A parcel with one farmable unit
 * gets both fields on it, half the acres each. A parcel with no farmable unit
 * cannot be farmed.
 *
 * Decision D8 (2026-12-10): the second soil gets its own field only when that
 * field would be at least MIN_FIELD_SHARE of the parcel and at least
 * MIN_FIELD_ACRES. Below that the soil is finer detail than the county soil
 * survey maps (a single limiting inclusion of 10% or less stays part of a map
 * unit, and areas under about 2 acres need unusually detailed field work; NRCS
 * National Soil Survey Handbook, part 627), so the parcel is treated as having
 * one farmable unit: two half-size fields on the largest one.
 */

import { soilUnitsByMukey, type DataPack, type TenureId } from './datapack';
import type { Parcel, SoilShare } from './mappack';

export type FieldId = 'F1' | 'F2';

export interface Field {
  readonly id: FieldId;
  /** SSURGO map unit the field lies on; soil properties are in the data pack. */
  readonly mukey: string;
  readonly acres: number;
}

export interface Farm {
  readonly parcelId: string;
  /** Owned or rented; null until the player chooses (F6). */
  readonly tenure: TenureId | null;
  readonly fields: readonly [Field, Field];
}

/** D8: smallest second field, as a share of the parcel's acres. */
export const MIN_FIELD_SHARE = 0.1;

/** D8: smallest second field, in acres. */
export const MIN_FIELD_ACRES = 2;

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

/** The parcel's farmable soil shares, largest first; ties go to the lower mukey (same order as the pipeline). */
export function farmableShares(parcel: Parcel, data: DataPack): SoilShare[] {
  const units = soilUnitsByMukey(data);
  return parcel.soils
    .filter((s) => units.get(s.mukey)?.farmable === true)
    .sort((a, b) => b.pct - a.pct || Number(a.mukey) - Number(b.mukey));
}

export function isFarmable(parcel: Parcel, data: DataPack): boolean {
  return farmableShares(parcel, data).length > 0;
}

/** The two fields for a parcel, or null when the parcel has no farmable soil. */
export function planFields(parcel: Parcel, data: DataPack): readonly [Field, Field] | null {
  const [first, second] = farmableShares(parcel, data);
  if (!first) return null;
  if (second) {
    const acres1 = round2((parcel.acres * first.pct) / (first.pct + second.pct));
    const acres2 = round2(parcel.acres - acres1);
    if (acres2 >= MIN_FIELD_ACRES && acres2 >= MIN_FIELD_SHARE * parcel.acres) {
      return [
        { id: 'F1', mukey: first.mukey, acres: acres1 },
        { id: 'F2', mukey: second.mukey, acres: acres2 },
      ];
    }
  }
  const half = round2(parcel.acres / 2);
  return [
    { id: 'F1', mukey: first.mukey, acres: half },
    { id: 'F2', mukey: first.mukey, acres: round2(parcel.acres - half) },
  ];
}

/**
 * The parcel's soil shares that have no field of their own: units that are
 * not farmable (D4) and farmable units that are too small for a field or
 * beyond the two largest (F4, D8). Largest first; empty when the parcel
 * cannot be farmed.
 */
export function soilsWithoutField(parcel: Parcel, data: DataPack): SoilShare[] {
  const fields = planFields(parcel, data);
  if (!fields) return [];
  const used = new Set(fields.map((f) => f.mukey));
  return parcel.soils
    .filter((s) => !used.has(s.mukey))
    .sort((a, b) => b.pct - a.pct || Number(a.mukey) - Number(b.mukey));
}
