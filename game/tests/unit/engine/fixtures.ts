/** Synthetic map packs for engine tests (same JSON shape as the pipeline writes). */

type Pt = [number, number];

/** Clockwise square ring (Esri outer boundary). */
export function square(x: number, y: number, size: number): Pt[] {
  return [
    [x, y],
    [x, y + size],
    [x + size, y + size],
    [x + size, y],
    [x, y],
  ];
}

/** Counter-clockwise square ring (Esri hole). */
export function hole(x: number, y: number, size: number): Pt[] {
  return square(x, y, size).reverse();
}

/** Delta-encode a closed ring the way the pipeline does. */
export function encode(ring: Pt[]): number[] {
  const first = ring[0] as Pt;
  const flat = [first[0], first[1]];
  for (let i = 1; i < ring.length; i += 1) {
    const [x0, y0] = ring[i - 1] as Pt;
    const [x1, y1] = ring[i] as Pt;
    flat.push(x1 - x0, y1 - y0);
  }
  return flat;
}

function bbox(rings: Pt[][]): number[] {
  const xs = rings.flat().map((p) => p[0]);
  const ys = rings.flat().map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export interface ParcelSpec {
  rings: Pt[][];
  acres?: number;
  dorUc?: string;
  zoning?: string;
}

const SQ_M_PER_ACRE = 4046.8564224;

/** 300 m square is about 22.24 acres; the hole test parcel has a 100 m hole. */
export const DEFAULT_PARCELS: ParcelSpec[] = [
  { rings: [square(0, 2000, 300)], dorUc: '050' },
  { rings: [square(1000, 2000, 300), hole(1100, 2100, 100)], dorUc: '062' },
  { rings: [square(0, 0, 300)], dorUc: '056' },
  { rings: [square(1000, 0, 300), square(1400, 0, 200)], dorUc: '055' },
];

export function makePackJson(parcels: ParcelSpec[] = DEFAULT_PARCELS): Record<string, unknown> {
  const county = [square(-100, -100, 7000)];
  const city = [square(5000, 5000, 1000)];
  return {
    format: 'agroeco-mappack',
    format_version: 1,
    pack_version: '0.1.0',
    region: { id: 'suwannee', name: 'Suwannee Valley, Florida' },
    inputs: { parcel_shapes_sha256: 'a'.repeat(64), city_limits_sha256: 'b'.repeat(64), county_outline_sha256: 'c'.repeat(64) },
    crs: 'EPSG:3086',
    units: 'm',
    encoding: 'delta',
    size_budget_bytes: 2000000,
    disclaimer: 'Real shapes, not real listings.',
    sources: [{ id: 'fgio-fl-statewide-parcels', title: 't', url: 'u', license: 'l', accessed: 'a', kind: 'fetched' }],
    review_flags: [{ id: 'parcel-eligibility-interim', title: 'Interim eligibility', status: 'open', current_default: 'x' }],
    county_outline: { geoid: '12121', bbox: bbox(county), rings: county.map(encode), rings_dropped: 0,
      prov: { sources: ['census-tigerweb-counties-2026'], loc: 'GEOID 12121' } },
    municipalities: [{ name: 'LIVE OAK', bbox: bbox(city), rings: city.map(encode),
      prov: { sources: ['census-tigerweb-places-2026'], loc: 'Live Oak' } }],
    eligibility_rules: {
      basis: 'interim_land_use',
      include: 'selectable_only',
      agricultural_use_code_range: [50, 69],
      min_selectable_acres: 10,
      exclude_municipalities: true,
      review_flag: 'parcel-eligibility-interim',
      prov: { sources: ['fgio-fl-statewide-parcels'], loc: 'review register' },
    },
    parcels: {
      count: parcels.length,
      tolerance_m: 5,
      order: 'reading order',
      parcels_in_extract: parcels.length,
      excluded: {},
      prov: { sources: ['fgio-fl-statewide-parcels'], loc: 'CO_NO = 71' },
      items: parcels.map((p, i) => {
        const area = areaOf(p.rings);
        return {
          id: `P${String(i + 1).padStart(4, '0')}`,
          acres: p.acres ?? Math.round((area / SQ_M_PER_ACRE) * 100) / 100,
          dor_uc: p.dorUc ?? '050',
          zoning: p.zoning ?? 'unknown',
          bbox: bbox(p.rings),
          rings: p.rings.map(encode),
        };
      }),
    },
  };
}

function areaOf(rings: Pt[][]): number {
  let s = 0;
  for (const r of rings) {
    for (let i = 0; i + 1 < r.length; i += 1) {
      const [x0, y0] = r[i] as Pt;
      const [x1, y1] = r[i + 1] as Pt;
      s += x0 * y1 - x1 * y0;
    }
  }
  return Math.abs(s) / 2;
}
