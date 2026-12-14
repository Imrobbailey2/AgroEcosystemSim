import { describe, expect, it } from 'vitest';
import { checkPackPair, DataPackError, loadDataPack, soilUnitsByMukey } from '../../../src/engine/datapack';
import { loadMapPack } from '../../../src/engine/mappack';
import { FIXTURE_SOIL_UNITS, makeDataPackJson, makePackJson } from './fixtures';

type Json = Record<string, unknown>;

function mutate(fn: (p: Json) => void): Json {
  const p = makeDataPackJson();
  fn(p);
  return p;
}

function units(p: Json): Json[] {
  return p.soil_units as Json[];
}

describe('loadDataPack', () => {
  it('loads soil units and tenure options', () => {
    const data = loadDataPack(makeDataPackJson());
    expect(data.region.id).toBe('suwannee');
    expect(data.packVersion).toBe('0.1.0');
    expect(data.soilUnits.map((u) => [u.musym, u.farmable])).toEqual([
      ['A', true],
      ['B', true],
      ['W', false],
      ['C', true],
    ]);
    expect(data.soilUnits[0]).toEqual({
      id: 'fl121-a',
      mukey: '100',
      musym: 'A',
      muname: 'A test unit',
      farmable: true,
      componentName: 'A soil',
      drainageClass: 'Well drained',
      tawMmTop100cm: 40,
    });
    expect(data.soilUnits[2]?.tawMmTop100cm).toBeNull();
    expect(data.soilUnits[2]?.drainageClass).toBeNull();
    expect(data.tenureIds).toEqual(['owned', 'rented']);
  });

  it('indexes soil units by mukey', () => {
    const data = loadDataPack(makeDataPackJson());
    expect(soilUnitsByMukey(data).get('300')?.musym).toBe('W');
    expect(soilUnitsByMukey(data)).toBe(soilUnitsByMukey(data));
  });

  it('rejects input that is not an object', () => {
    expect(() => loadDataPack([])).toThrow(/root must be an object/);
    expect(() => loadDataPack(null)).toThrow(DataPackError);
  });

  it.each<[string, (p: Json) => void, RegExp]>([
    ['wrong format', (p: Json) => { p.format = 'agroeco-mappack'; }, /format must be agroeco-datapack/],
    ['old format version', (p: Json) => { p.format_version = 1; }, /format_version 1 is not supported \(expected 2\)/],
    ['no soil units', (p: Json) => { p.soil_units = []; }, /soil_units is empty/],
    ['no farmable unit', (p: Json) => { p.soil_units = units(makeDataPackJson(FIXTURE_SOIL_UNITS.filter((u) => !u.farmable))); }, /no farmable unit/],
    ['repeated mukey', (p: Json) => { (units(p)[1] as Json).mukey = '100'; }, /repeated mukey/],
    ['repeated id', (p: Json) => { (units(p)[1] as Json).id = 'fl121-a'; }, /repeated id/],
    ['bad mukey', (p: Json) => { (units(p)[0] as Json).mukey = 'FL121-43'; }, /mukey must be digits/],
    ['farmable without layers', (p: Json) => { (units(p)[0] as Json).layers = []; }, /farmable but has no layers/],
    ['farmable without water', (p: Json) => { (units(p)[0] as Json).taw_mm_top_100cm = null; }, /no plant-available water/],
    ['negative water', (p: Json) => { (units(p)[0] as Json).taw_mm_top_100cm = -1; }, /non-negative/],
    ['farmable not a boolean', (p: Json) => { (units(p)[0] as Json).farmable = 'yes'; }, /farmable must be a boolean/],
    ['unknown tenure', (p: Json) => { p.tenure_options = [{ id: 'leased' }]; }, /owned or rented/],
    ['repeated tenure', (p: Json) => { p.tenure_options = [{ id: 'owned' }, { id: 'owned' }]; }, /repeated id/],
  ])('rejects %s', (_name, fn, message) => {
    const input = mutate(fn);
    expect(() => loadDataPack(input)).toThrow(DataPackError);
    expect(() => loadDataPack(input)).toThrow(message);
  });
});

describe('checkPackPair', () => {
  const map = loadMapPack(makePackJson());

  it('accepts packs for the same region with every map unit present', () => {
    expect(() => checkPackPair(map, loadDataPack(makeDataPackJson()))).not.toThrow();
  });

  it('rejects a data pack missing a map unit', () => {
    const data = loadDataPack(makeDataPackJson(FIXTURE_SOIL_UNITS.filter((u) => u.musym !== 'C')));
    expect(() => checkPackPair(map, data)).toThrow(/missing from soil_units: C \(400\)/);
  });

  it('rejects packs for different regions', () => {
    const json = makeDataPackJson();
    json.region = { id: 'alachua', name: 'Alachua' };
    expect(() => checkPackPair(map, loadDataPack(json))).toThrow(/does not match the map pack region/);
  });
});
