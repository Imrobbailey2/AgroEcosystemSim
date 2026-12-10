// @vitest-environment node
/**
 * The committed Suwannee map pack and data pack belong together, and every
 * parcel can be turned into a farm except those with no farmable soil
 * (step 4a.2 rebuild, run 48561794852: P0822, P0854, P0867, P0948, P0967,
 * P5761).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkPackPair, loadDataPack, soilUnitsByMukey } from '../../../src/engine/datapack';
import {
  MIN_FIELD_ACRES,
  MIN_FIELD_SHARE,
  farmableShares,
  isFarmable,
  planFields,
  soilsWithoutField,
} from '../../../src/engine/farm';
import { loadMapPack } from '../../../src/engine/mappack';
import { replay } from '../../../src/engine/state';

const PACKS = new URL('../../../../data/packs/', import.meta.url);
const map = loadMapPack(JSON.parse(readFileSync(new URL('suwannee-map-v0.1.0.json', PACKS), 'utf8')));
const data = loadDataPack(JSON.parse(readFileSync(new URL('suwannee-v0.1.0.json', PACKS), 'utf8')));

const NOT_FARMABLE = ['P0822', 'P0854', 'P0867', 'P0948', 'P0967', 'P5761'];

function parcel(id: string) {
  const p = map.parcels.find((x) => x.id === id);
  if (!p) throw new Error(`${id} missing from the map pack`);
  return p;
}

function musyms(fields: readonly { readonly mukey: string }[] | null): string[] {
  const units = soilUnitsByMukey(data);
  return (fields ?? []).map((f) => units.get(f.mukey)?.musym ?? '?');
}

describe('suwannee packs, farms', () => {
  it('belong together', () => {
    expect(() => checkPackPair(map, data)).not.toThrow();
    expect(map.soils.areasymbol).toBe('FL121');
    expect(data.soilUnits.filter((u) => !u.farmable).map((u) => u.musym).sort()).toEqual(['61', '83', '99']);
  });

  it('only the 6 parcels with no farmable soil cannot be farmed', () => {
    expect(map.parcels.filter((p) => !isFarmable(p, data)).map((p) => p.id)).toEqual(NOT_FARMABLE);
  });

  it('every other parcel gets 2 fields that add up to its acres (F4)', () => {
    const bad = map.parcels.filter((p) => {
      const fields = planFields(p, data);
      if (!fields) return !NOT_FARMABLE.includes(p.id);
      const sum = fields[0].acres + fields[1].acres;
      return Math.abs(sum - p.acres) > 0.005;
    });
    expect(bad.map((p) => p.id)).toEqual([]);
  });

  it('spot-check row 1, P0001: fields on 43 and 14', () => {
    const fields = planFields(parcel('P0001'), data);
    expect(musyms(fields)).toEqual(['43', '14']);
    expect(fields?.[0].acres).toBeCloseTo(21.55, 1);
    expect(fields?.[1].acres).toBeCloseTo(8.93, 1);
  });

  it('spot-check row 2, P2988: no field on the water, and soil 2 is too small for one (D4, D8)', () => {
    const p = parcel('P2988');
    const fields = planFields(p, data);
    expect(musyms(fields)).toEqual(['7', '7']);
    expect(fields?.[0].acres).toBeCloseTo(p.acres / 2, 2);
    expect(musyms(soilsWithoutField(p, data))).toContain('99');
    expect(musyms(soilsWithoutField(p, data))).toContain('2');
  });

  it('parcels whose second soil is too small get two half fields on the main soil (D8)', () => {
    let merged = 0;
    for (const p of map.parcels) {
      const shares = farmableShares(p, data);
      const fields = planFields(p, data);
      if (shares.length < 2 || !fields) continue;
      const [first, second] = shares;
      if (!first || !second) continue;
      const acres1 = Math.round(((p.acres * first.pct) / (first.pct + second.pct)) * 100) / 100;
      const acres2 = Math.round((p.acres - acres1) * 100) / 100;
      const small = acres2 < MIN_FIELD_ACRES || acres2 < MIN_FIELD_SHARE * p.acres;
      if (fields[1].mukey === first.mukey) {
        merged += 1;
        expect(small, `${p.id} lost its second field`).toBe(true);
      } else {
        expect(small, `${p.id} kept a field that is too small`).toBe(false);
      }
    }
    console.info(`D8: ${merged} of ${map.parcels.length} parcels have their second soil merged into the first`);
    expect(merged).toBeGreaterThan(0);
  });

  it('spot-check row 3, P2891: fields on 35 and 46', () => {
    expect(musyms(planFields(parcel('P2891'), data))).toEqual(['35', '46']);
  });

  it('a farm replays to the same state, and a parcel with no farmable soil is refused', () => {
    const log = [
      { type: 'selectParcel', parcelId: 'P0822' },
      { type: 'establishFarm', parcelId: 'P0822' },
      { type: 'selectParcel', parcelId: 'P0001' },
      { type: 'establishFarm', parcelId: 'P0001' },
      { type: 'setTenure', tenure: 'rented' },
    ] as const;
    const a = replay(map, log, {}, data);
    expect(a.rejections.map((r) => r.rejection.code)).toEqual(['no_farmable_soil']);
    expect(a.state.farm?.parcelId).toBe('P0001');
    expect(a.state.farm?.tenure).toBe('rented');
    expect(JSON.stringify(replay(map, log, {}, data).state)).toBe(JSON.stringify(a.state));
  });
});
