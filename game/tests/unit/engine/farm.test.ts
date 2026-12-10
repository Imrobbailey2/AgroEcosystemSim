import { describe, expect, it } from 'vitest';
import { loadDataPack } from '../../../src/engine/datapack';
import {
  MIN_FIELD_ACRES,
  MIN_FIELD_SHARE,
  farmableShares,
  isFarmable,
  planFields,
  soilsWithoutField,
} from '../../../src/engine/farm';
import { loadMapPack, type Parcel } from '../../../src/engine/mappack';
import { makeDataPackJson, makePackJson, square, type SoilSpec } from './fixtures';

const data = loadDataPack(makeDataPackJson());

/** One parcel with the given acres and soil shares (mu: 0 A, 1 B, 2 W water, 3 C). */
function parcelWith(acres: number, soils: SoilSpec[]): Parcel {
  const pack = loadMapPack(makePackJson([{ rings: [square(0, 0, 300)], acres, soils }]));
  const p = pack.parcels[0];
  if (!p) throw new Error('fixture parcel missing');
  return p;
}

function total(fields: readonly { acres: number }[]): number {
  return fields.reduce((s, f) => s + f.acres, 0);
}

describe('planFields', () => {
  it('puts the 2 fields on the 2 largest farmable units, sized by share', () => {
    const fields = planFields(parcelWith(100, [{ mu: 1, pct: 60 }, { mu: 0, pct: 30 }, { mu: 3, pct: 10 }]), data);
    expect(fields).toEqual([
      { id: 'F1', mukey: '200', acres: 66.67 },
      { id: 'F2', mukey: '100', acres: 33.33 },
    ]);
  });

  it('never makes a field on water, and the fields still cover the whole parcel (D4)', () => {
    const parcel = parcelWith(40, [
      { mu: 1, pct: 50 },
      { mu: 2, pct: 30 },
      { mu: 0, pct: 20 },
    ]);
    const fields = planFields(parcel, data);
    expect(fields?.map((f) => f.mukey)).toEqual(['200', '100']);
    expect(fields?.[0].acres).toBe(28.57);
    expect(fields?.[1].acres).toBe(11.43);
    expect(total(fields ?? [])).toBeCloseTo(40, 10);
  });

  it('gives a second soil under 2 acres no field of its own (D8), like P2988', () => {
    // P2988: 70.6% on a soil, 15.5% water, then two smaller soils; the second
    // field would be 1.05 acres, so both fields go on the largest soil.
    const parcel = parcelWith(11.04, [
      { mu: 1, pct: 70.6 },
      { mu: 2, pct: 15.5 },
      { mu: 0, pct: 7.4 },
      { mu: 3, pct: 6.5 },
    ]);
    const fields = planFields(parcel, data);
    expect(fields).toEqual([
      { id: 'F1', mukey: '200', acres: 5.52 },
      { id: 'F2', mukey: '200', acres: 5.52 },
    ]);
    expect(soilsWithoutField(parcel, data).map((s) => s.musym)).toEqual(['W', 'A', 'C']);
  });

  it('gives a second soil under 10% of the parcel no field of its own (D8)', () => {
    const kept = planFields(parcelWith(100, [{ mu: 1, pct: 89 }, { mu: 0, pct: 11 }]), data);
    expect(kept?.map((f) => [f.mukey, f.acres])).toEqual([
      ['200', 89],
      ['100', 11],
    ]);
    const merged = planFields(parcelWith(100, [{ mu: 1, pct: 91 }, { mu: 0, pct: 9 }]), data);
    expect(merged?.map((f) => [f.mukey, f.acres])).toEqual([
      ['200', 50],
      ['200', 50],
    ]);
  });

  it('keeps a second field of exactly 2 acres and 10% (D8 limits are inclusive)', () => {
    expect(MIN_FIELD_ACRES).toBe(2);
    expect(MIN_FIELD_SHARE).toBe(0.1);
    const fields = planFields(parcelWith(20, [{ mu: 1, pct: 90 }, { mu: 0, pct: 10 }]), data);
    expect(fields?.map((f) => [f.mukey, f.acres])).toEqual([
      ['200', 18],
      ['100', 2],
    ]);
    const small = planFields(parcelWith(15, [{ mu: 1, pct: 88 }, { mu: 0, pct: 12 }]), data);
    expect(small?.map((f) => f.mukey)).toEqual(['200', '200']);
  });

  it('lists the soils without a field, largest first', () => {
    const parcel = parcelWith(100, [{ mu: 1, pct: 60 }, { mu: 0, pct: 30 }, { mu: 3, pct: 6 }, { mu: 2, pct: 4 }]);
    expect(soilsWithoutField(parcel, data).map((s) => [s.musym, s.pct])).toEqual([
      ['C', 6],
      ['W', 4],
    ]);
    expect(soilsWithoutField(parcelWith(12, [{ mu: 2, pct: 100 }]), data)).toEqual([]);
  });

  it('puts both fields on the only farmable unit, half each (A1)', () => {
    const fields = planFields(parcelWith(30.49, [{ mu: 0, pct: 80 }, { mu: 2, pct: 20 }]), data);
    expect(fields?.map((f) => [f.id, f.mukey])).toEqual([
      ['F1', '100'],
      ['F2', '100'],
    ]);
    expect(total(fields ?? [])).toBeCloseTo(30.49, 10);
    expect(Math.abs((fields?.[0].acres ?? 0) - (fields?.[1].acres ?? 0))).toBeLessThanOrEqual(0.011);
  });

  it('returns null for a parcel with no farmable soil', () => {
    const parcel = parcelWith(12, [{ mu: 2, pct: 100 }]);
    expect(planFields(parcel, data)).toBeNull();
    expect(isFarmable(parcel, data)).toBe(false);
  });

  it('breaks share ties by the lower mukey, as the pipeline does', () => {
    const shares = farmableShares(parcelWith(20, [{ mu: 3, pct: 50 }, { mu: 1, pct: 50 }]), data);
    expect(shares.map((s) => s.musym)).toEqual(['B', 'C']);
  });

  it('treats a map unit missing from the data pack as not farmable', () => {
    const noC = loadDataPack(makeDataPackJsonWithout('400'));
    expect(planFields(parcelWith(10, [{ mu: 3, pct: 100 }]), noC)).toBeNull();
  });

  it('field acres always add up to the parcel acres (F4)', () => {
    for (let i = 0; i < 200; i += 1) {
      const acres = 10 + ((i * 37.13) % 600);
      const p1 = 20 + (i % 60);
      const fields = planFields(parcelWith(Math.round(acres * 100) / 100, [{ mu: 1, pct: p1 }, { mu: 3, pct: 100 - p1 }]), data);
      expect(fields).not.toBeNull();
      expect(Math.abs(total(fields ?? []) - Math.round(acres * 100) / 100)).toBeLessThan(0.005);
    }
  });
});

function makeDataPackJsonWithout(mukey: string): Record<string, unknown> {
  const json = makeDataPackJson();
  json.soil_units = (json.soil_units as { mukey: string }[]).filter((u) => u.mukey !== mukey);
  return json;
}
