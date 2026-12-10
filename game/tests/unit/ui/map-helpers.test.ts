import { describe, expect, it } from 'vitest';
import type { Parcel } from '../../../src/engine/mappack';
import { LAND_USE_GROUPS, LAND_USE_LABELS, landUseGroup, landUseLabel } from '../../../src/ui/map/landUse';
import { DEFAULT_FILTER, filterParcels, PAGE_SIZE, pageOf, parseAcres } from '../../../src/ui/map/parcelFilter';
import {
  bboxToView,
  frameOf,
  MIN_VIEW_WIDTH,
  panView,
  ringsToPath,
  viewBoxAttr,
  zoomView,
} from '../../../src/ui/map/viewport';

function parcel(id: string, acres: number, dorUc: string): Parcel {
  return { id, acres, dorUc, zoning: 'unknown', bbox: [0, 0, 1, 1], rings: [], coveragePct: 100, soils: [] };
}

describe('land-use labels', () => {
  it('names every agricultural code 050-069', () => {
    for (let n = 50; n <= 69; n += 1) expect(LAND_USE_LABELS[n]).toBeTruthy();
    expect(landUseLabel('051')).toBe('Cropland, soil capability Class I');
    expect(landUseLabel('068')).toBe('Dairies, feed lots');
  });

  it('falls back to the code when unknown', () => {
    expect(landUseLabel('012')).toBe('Land-use code 012');
    expect(landUseLabel('abc')).toBe('Land-use code abc');
  });

  it('groups cover 50-69 once each', () => {
    const covered: number[] = [];
    for (const g of LAND_USE_GROUPS) for (let n = g.codes[0]; n <= g.codes[1]; n += 1) covered.push(n);
    expect(covered.sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => 50 + i));
    expect(landUseGroup('062')?.id).toBe('grazing');
    expect(landUseGroup('012')).toBeUndefined();
  });
});

describe('parcel filter', () => {
  const parcels = [
    parcel('P0003', 40, '062'),
    parcel('P0001', 12.5, '051'),
    parcel('P0012', 300, '055'),
    parcel('P0002', 12.5, '066'),
  ];

  it('sorts by ID by default', () => {
    expect(filterParcels(parcels, DEFAULT_FILTER).map((p) => p.id)).toEqual(['P0001', 'P0002', 'P0003', 'P0012']);
  });

  it('matches part of the ID, ignoring case', () => {
    expect(filterParcels(parcels, { ...DEFAULT_FILTER, idQuery: ' p001 ' }).map((p) => p.id)).toEqual([
      'P0012',
    ]);
  });

  it('filters by acres and land-use group', () => {
    expect(filterParcels(parcels, { ...DEFAULT_FILTER, minAcres: 13, maxAcres: 100 }).map((p) => p.id)).toEqual([
      'P0003',
    ]);
    expect(filterParcels(parcels, { ...DEFAULT_FILTER, groupId: 'timberland' }).map((p) => p.id)).toEqual(['P0012']);
  });

  it('sorts by acres with ID as tie-break', () => {
    expect(filterParcels(parcels, { ...DEFAULT_FILTER, sort: 'acres-desc' }).map((p) => p.id)).toEqual([
      'P0012',
      'P0003',
      'P0001',
      'P0002',
    ]);
    expect(filterParcels(parcels, { ...DEFAULT_FILTER, sort: 'acres-asc' }).map((p) => p.id)).toEqual([
      'P0001',
      'P0002',
      'P0003',
      'P0012',
    ]);
  });

  it('does not change the input', () => {
    const before = parcels.map((p) => p.id);
    filterParcels(parcels, { ...DEFAULT_FILTER, sort: 'acres-desc' });
    expect(parcels.map((p) => p.id)).toEqual(before);
  });

  it('parses acreage fields', () => {
    expect(parseAcres('')).toBeNull();
    expect(parseAcres('  ')).toBeNull();
    expect(parseAcres('12.5')).toBe(12.5);
    expect(parseAcres('-3')).toBeNull();
    expect(parseAcres('abc')).toBeNull();
  });
});

describe('paging', () => {
  const items = Array.from({ length: 120 }, (_, i) => i);

  it('shows 50 at a time', () => {
    expect(PAGE_SIZE).toBe(50);
    const p = pageOf(items, 0);
    expect(p.items).toHaveLength(50);
    expect([p.first, p.last, p.total, p.pageCount]).toEqual([1, 50, 120, 3]);
  });

  it('clamps the page number', () => {
    const last = pageOf(items, 9);
    expect([last.page, last.first, last.last]).toEqual([2, 101, 120]);
    expect(pageOf(items, -1).page).toBe(0);
  });

  it('handles no items', () => {
    const p = pageOf([], 3);
    expect([p.page, p.pageCount, p.first, p.last, p.total]).toEqual([0, 1, 0, 0, 0]);
  });
});

describe('viewport', () => {
  const frame = frameOf([1000, 2000, 5000, 6000]);

  it('flips y and drops the repeated closing point', () => {
    const ring = [
      [1000, 2000],
      [1000, 3000],
      [2000, 3000],
      [1000, 2000],
    ] as const;
    expect(ringsToPath([ring], frame)).toBe('M0 4000L0 3000L1000 3000Z');
  });

  it('frames a bbox with a margin', () => {
    const v = bboxToView([1000, 2000, 5000, 6000], frame, 0.1);
    expect(v).toEqual({ x: -400, y: -400, w: 4800, h: 4800 });
  });

  it('zooms about the centre within limits', () => {
    const home = { x: 0, y: 0, w: 4000, h: 2000 };
    expect(zoomView(home, 0.5)).toEqual({ x: 1000, y: 500, w: 2000, h: 1000 });
    expect(zoomView(home, 0.01).w).toBe(MIN_VIEW_WIDTH);
    expect(zoomView(zoomView(home, 0.5), 4, home)).toEqual(home);
  });

  it('pans by a fraction of the view', () => {
    expect(panView({ x: 0, y: 0, w: 400, h: 200 }, 0.25, -0.5)).toEqual({ x: 100, y: -100, w: 400, h: 200 });
  });

  it('formats the view box', () => {
    expect(viewBoxAttr({ x: 1.234, y: -2, w: 300.06, h: 4 })).toBe('1.2 -2 300.1 4');
  });
});
