import { describe, expect, it } from 'vitest';
import { decodeRing, loadMapPack, MapPackError } from '../../../src/engine/mappack';
import { encode, makePackJson, square } from './fixtures';

type Json = Record<string, unknown>;

function mutate(fn: (p: Json) => void): Json {
  const p = makePackJson();
  fn(p);
  return p;
}

function items(p: Json): Json[] {
  return (p.parcels as Json).items as Json[];
}

describe('loadMapPack', () => {
  it('loads a valid pack and decodes rings to points', () => {
    const pack = loadMapPack(makePackJson());
    expect(pack.region.id).toBe('suwannee');
    expect(pack.crs).toBe('EPSG:3086');
    expect(pack.parcels.map((p) => p.id)).toEqual(['P0001', 'P0002', 'P0003', 'P0004']);
    expect(pack.parcels[0]?.rings[0]).toEqual(square(0, 2000, 300));
    expect(pack.parcels[0]?.dorUc).toBe('050');
    expect(pack.eligibilityRules.agriculturalUseCodeRange).toEqual([50, 69]);
    expect(pack.eligibilityRules.minSelectableAcres).toBe(10);
    expect(pack.municipalities[0]?.name).toBe('LIVE OAK');
    expect(pack.disclaimer.length).toBeGreaterThan(0);
  });

  it('resolves soil shares to map units', () => {
    const pack = loadMapPack(
      makePackJson([
        { rings: [square(0, 0, 300)], soils: [{ mu: 1, pct: 61.4 }, { mu: 2, pct: 38.6 }], coveragePct: 99.5 },
      ]),
    );
    expect(pack.soils.areasymbol).toBe('FL121');
    expect(pack.soils.minCoveragePct).toBe(95);
    expect(pack.soils.mapUnits.map((u) => u.musym)).toEqual(['A', 'B', 'W', 'C']);
    expect(pack.parcels[0]?.coveragePct).toBe(99.5);
    expect(pack.parcels[0]?.soils).toEqual([
      { mukey: '200', musym: 'B', pct: 61.4 },
      { mukey: '300', musym: 'W', pct: 38.6 },
    ]);
  });

  it('rejects input that is not an object', () => {
    expect(() => loadMapPack([])).toThrow(/root must be an object/);
    expect(() => loadMapPack(null)).toThrow(MapPackError);
  });

  it.each<[string, (p: Json) => void, RegExp]>([
    ['wrong format', (p: Json) => { p.format = 'agroeco-datapack'; }, /format must be/],
    ['newer format version', (p: Json) => { p.format_version = 3; }, /format_version 3 is not supported \(expected 2\)/],
    ['version 1 pack (soil shares optional)', (p: Json) => { p.format_version = 1; }, /format_version 1/],
    ['missing soils block', (p: Json) => { delete p.soils; }, /soils must be an object/],
    ['no map units', (p: Json) => { (p.soils as Json).map_units = []; }, /map_units is empty/],
    ['repeated mukey', (p: Json) => { (p.soils as Json).map_units = [{ mukey: '1', musym: 'A' }, { mukey: '1', musym: 'B' }]; }, /repeated mukey/],
    ['bad areasymbol', (p: Json) => { (p.soils as Json).areasymbol = 'Suwannee'; }, /areasymbol/],
    ['parcel without soils', (p: Json) => { (items(p)[0] as Json).soils = []; }, /soils must have at least one/],
    ['soil index out of range', (p: Json) => { (items(p)[0] as Json).soils = [{ mu: 4, pct: 100 }]; }, /mu 4 is not in soils.map_units/],
    ['negative soil index', (p: Json) => { (items(p)[0] as Json).soils = [{ mu: -1, pct: 100 }]; }, /mu -1/],
    ['zero share', (p: Json) => { (items(p)[0] as Json).soils = [{ mu: 0, pct: 0 }]; }, /pct must be positive/],
    ['share over 100', (p: Json) => { (items(p)[0] as Json).soils = [{ mu: 0, pct: 120 }]; }, /between 0 and 100/],
    ['missing coverage', (p: Json) => { delete (items(p)[0] as Json).coverage_pct; }, /coverage_pct/],
    ['wrong units', (p: Json) => { p.units = 'ft'; }, /units/],
    ['count mismatch', (p: Json) => { (p.parcels as Json).count = 9; }, /count/],
    ['ID gap', (p: Json) => { (items(p)[1] as Json).id = 'P0009'; }, /expected P0002/],
    ['real-looking parcel ID', (p: Json) => { (items(p)[0] as Json).id = '12-34-56-0001'; }, /expected P0001/],
    ['bad land-use code', (p: Json) => { (items(p)[0] as Json).dor_uc = '50'; }, /3 digits/],
    ['zero acres', (p: Json) => { (items(p)[0] as Json).acres = 0; }, /positive/],
    ['open ring', (p: Json) => { ((items(p)[0] as Json).rings as number[][])[0]?.push(1, 1); }, /not closed/],
    ['short ring', (p: Json) => { (items(p)[0] as Json).rings = [[0, 0, 1, 0, -1, 0]]; }, /8 or more/],
    ['non-integer coordinate', (p: Json) => { (items(p)[0] as Json).rings = [[0.5, 0, 0, 1, 1, 0, -1, -1]]; }, /integer/],
    ['reversed bbox', (p: Json) => { (items(p)[0] as Json).bbox = [10, 0, 0, 10]; }, /min greater than max/],
    ['missing review flag', (p: Json) => { p.review_flags = []; }, /review flag/],
    ['missing prov', (p: Json) => { delete (p.parcels as Json).prov; }, /parcels.prov/],
  ])('rejects %s', (_name, fn, message) => {
    const input = mutate(fn);
    expect(() => loadMapPack(input)).toThrow(MapPackError);
    expect(() => loadMapPack(input)).toThrow(message);
  });
});

describe('decodeRing', () => {
  it('reverses the pipeline delta encoding', () => {
    const ring = square(500, 700, 40);
    expect(decodeRing(encode(ring))).toEqual(ring);
  });
});
