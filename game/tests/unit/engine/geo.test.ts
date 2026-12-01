import { describe, expect, it } from 'vitest';
import {
  bboxOfRings,
  ParcelIndex,
  pointInPolygon,
  polygonAreaAcres,
  polygonAreaM2,
  ringArea2,
} from '../../../src/engine/geo';
import { loadMapPack } from '../../../src/engine/mappack';
import { hole, makePackJson, square } from './fixtures';

const pack = loadMapPack(makePackJson());

describe('areas', () => {
  it('clockwise outer rings are negative, holes positive (Esri order)', () => {
    expect(ringArea2(square(0, 0, 10))).toBe(-200);
    expect(ringArea2(hole(0, 0, 10))).toBe(200);
  });

  it('a hole is subtracted and parts are added', () => {
    expect(polygonAreaM2([square(0, 0, 300)])).toBe(90000);
    expect(polygonAreaM2([square(0, 0, 300), hole(100, 100, 100)])).toBe(80000);
    expect(polygonAreaM2([square(0, 0, 300), square(400, 0, 200)])).toBe(130000);
    expect(polygonAreaAcres([square(0, 0, 300)])).toBeCloseTo(22.24, 2);
  });

  it('bbox of rings', () => {
    expect(bboxOfRings([square(10, 20, 5), square(-5, 0, 1)])).toEqual([-5, 0, 15, 25]);
  });
});

describe('pointInPolygon', () => {
  const withHole = [square(0, 0, 300), hole(100, 100, 100)];
  it('inside, outside and inside the hole', () => {
    expect(pointInPolygon(withHole, 50, 50)).toBe(true);
    expect(pointInPolygon(withHole, 350, 50)).toBe(false);
    expect(pointInPolygon(withHole, 150, 150)).toBe(false);
  });

  it('either part of a multi-part parcel', () => {
    const parts = [square(0, 0, 100), square(200, 0, 100)];
    expect(pointInPolygon(parts, 50, 50)).toBe(true);
    expect(pointInPolygon(parts, 250, 50)).toBe(true);
    expect(pointInPolygon(parts, 150, 50)).toBe(false);
  });
});

describe('ParcelIndex', () => {
  const index = new ParcelIndex(pack.parcels, 500);

  it('finds the parcel under a point', () => {
    expect(index.parcelAt(150, 2150)?.id).toBe('P0001');
    expect(index.parcelAt(1050, 2050)?.id).toBe('P0002');
    expect(index.parcelAt(150, 150)?.id).toBe('P0003');
    expect(index.parcelAt(1500, 100)?.id).toBe('P0004');
  });

  it('returns null in a hole, between parcels and off the map', () => {
    expect(index.parcelAt(1150, 2150)).toBeNull();
    expect(index.parcelAt(600, 600)).toBeNull();
    expect(index.parcelAt(-99999, 99999)).toBeNull();
  });

  it('matches a brute-force search on a grid of points', () => {
    for (let x = -50; x <= 1700; x += 37) {
      for (let y = -50; y <= 2400; y += 41) {
        const brute = pack.parcels.find((p) => pointInPolygon(p.rings, x, y))?.id ?? null;
        expect(index.parcelAt(x, y)?.id ?? null).toBe(brute);
      }
    }
  });

  it('lists the parcels in a view box', () => {
    expect(index.parcelsInBBox([0, 0, 400, 400]).map((p) => p.id)).toEqual(['P0003']);
    expect(index.parcelsInBBox([-1000, -1000, 5000, 5000]).map((p) => p.id).sort()).toEqual([
      'P0001',
      'P0002',
      'P0003',
      'P0004',
    ]);
  });

  it('copes with an empty parcel list', () => {
    const empty = new ParcelIndex([]);
    expect(empty.parcelAt(0, 0)).toBeNull();
    expect(empty.parcelsInBBox([0, 0, 1, 1])).toEqual([]);
  });
});
