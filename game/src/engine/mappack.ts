/**
 * County map pack loader (Increment 3, step 3; soil shares from Increment 4a,
 * step 3).
 *
 * Checks parsed JSON from `data/packs/<region>-map-v<version>.json` (format
 * `agroeco-mappack` v2, see `schemas/mappack.schema.json`) at runtime and
 * returns it with every ring decoded from delta-encoded integers into points
 * and every parcel's soil shares resolved to map units. Bad input throws a
 * `MapPackError` naming the first problem found.
 *
 * Version 2 (decision D6, 2026-12-10) makes the soil shares required; version 1
 * packs, which may lack them, are rejected.
 */

export const MAP_PACK_FORMAT = 'agroeco-mappack';
export const MAP_PACK_FORMAT_VERSION = 2;

/** A point in the pack CRS (EPSG:3086), whole metres: [x, y]. */
export type Point = readonly [number, number];
/** A closed ring: the last point repeats the first. */
export type Ring = readonly Point[];
/** [min x, min y, max x, max y] in metres. */
export type BBox = readonly [number, number, number, number];

export interface Prov {
  readonly sources: readonly string[];
  readonly loc: string;
  readonly method?: string;
}

export interface EligibilityRules {
  readonly basis: 'interim_land_use';
  readonly include: 'selectable_only';
  readonly agriculturalUseCodeRange: readonly [number, number];
  readonly minSelectableAcres: number;
  readonly excludeMunicipalities: boolean;
  readonly reviewFlag: string;
}

/** A SSURGO map unit listed in the pack; properties are in the data pack, joined on `mukey`. */
export interface MapUnitRef {
  readonly mukey: string;
  readonly musym: string;
}

/** One map unit's share of a parcel's soil-covered area. */
export interface SoilShare extends MapUnitRef {
  /** Percent of the soil-covered area, 0.1% steps. */
  readonly pct: number;
}

export interface Parcel {
  /** Anonymous ID (P0001...). Not a real parcel number. */
  readonly id: string;
  readonly acres: number;
  /** Florida DOR land-use code, 3 digits. */
  readonly dorUc: string;
  /** Zoning district, or 'unknown' under the interim rule. */
  readonly zoning: string;
  readonly bbox: BBox;
  /** Outer boundaries are clockwise, holes counter-clockwise (Esri order). */
  readonly rings: readonly Ring[];
  /** Percent of the parcel covered by the soil survey. */
  readonly coveragePct: number;
  /** Soil map-unit shares, largest first (pack order), including non-farmable units. */
  readonly soils: readonly SoilShare[];
}

export interface PackSoils {
  /** Soil survey area, e.g. FL121. */
  readonly areasymbol: string;
  readonly surveyVersion: string;
  readonly minCoveragePct: number;
  /** Map units on the selectable parcels; `Parcel.soils` refers to these. */
  readonly mapUnits: readonly MapUnitRef[];
}

export interface Municipality {
  readonly name: string;
  readonly bbox: BBox;
  readonly rings: readonly Ring[];
}

export interface ReviewFlag {
  readonly id: string;
  readonly title: string;
  readonly status: string;
}

export interface MapPack {
  readonly packVersion: string;
  readonly region: { readonly id: string; readonly name: string };
  readonly crs: string;
  readonly disclaimer: string;
  readonly reviewFlags: readonly ReviewFlag[];
  readonly countyOutline: { readonly geoid: string; readonly bbox: BBox; readonly rings: readonly Ring[] };
  readonly municipalities: readonly Municipality[];
  readonly eligibilityRules: EligibilityRules;
  readonly soils: PackSoils;
  readonly parcels: readonly Parcel[];
  readonly parcelProv: Prov;
}

export class MapPackError extends Error {
  constructor(message: string) {
    super(`map pack: ${message}`);
    this.name = 'MapPackError';
  }
}

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function obj(v: unknown, path: string): Obj {
  if (!isObj(v)) throw new MapPackError(`${path} must be an object`);
  return v;
}

function str(v: unknown, path: string): string {
  if (typeof v !== 'string' || v.length === 0) throw new MapPackError(`${path} must be a non-empty string`);
  return v;
}

function num(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new MapPackError(`${path} must be a finite number`);
  return v;
}

function int(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v)) throw new MapPackError(`${path} must be an integer`);
  return v;
}

function arr(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) throw new MapPackError(`${path} must be an array`);
  return v;
}

function bbox(v: unknown, path: string): BBox {
  const a = arr(v, path);
  if (a.length !== 4) throw new MapPackError(`${path} must have 4 numbers`);
  const x0 = int(a[0], `${path}[0]`);
  const y0 = int(a[1], `${path}[1]`);
  const x1 = int(a[2], `${path}[2]`);
  const y1 = int(a[3], `${path}[3]`);
  if (x0 > x1 || y0 > y1) throw new MapPackError(`${path} has min greater than max`);
  return [x0, y0, x1, y1];
}

/**
 * Decode one delta-encoded ring `[x0, y0, dx1, dy1, ...]` into points.
 * Throws unless it is an even-length integer list of at least 4 points that
 * closes on its first point.
 */
export function decodeRing(flat: unknown, path = 'ring'): Ring {
  const a = arr(flat, path);
  if (a.length < 8 || a.length % 2 !== 0) {
    throw new MapPackError(`${path} needs an even number (8 or more) of integers`);
  }
  let x = int(a[0], `${path}[0]`);
  let y = int(a[1], `${path}[1]`);
  const pts: Point[] = [[x, y]];
  for (let i = 2; i < a.length; i += 2) {
    x += int(a[i], `${path}[${i}]`);
    y += int(a[i + 1], `${path}[${i + 1}]`);
    pts.push([x, y]);
  }
  const first = pts[0] as Point;
  const last = pts[pts.length - 1] as Point;
  if (first[0] !== last[0] || first[1] !== last[1]) throw new MapPackError(`${path} is not closed`);
  return pts;
}

function rings(v: unknown, path: string): Ring[] {
  const a = arr(v, path);
  if (a.length === 0) throw new MapPackError(`${path} must have at least one ring`);
  return a.map((r, i) => decodeRing(r, `${path}[${i}]`));
}

function prov(v: unknown, path: string): Prov {
  const o = obj(v, path);
  const sources = arr(o.sources, `${path}.sources`).map((s, i) => str(s, `${path}.sources[${i}]`));
  if (sources.length === 0) throw new MapPackError(`${path}.sources must not be empty`);
  const p: Prov = { sources, loc: str(o.loc, `${path}.loc`) };
  return typeof o.method === 'string' ? { ...p, method: o.method } : p;
}

const PARCEL_ID = /^P\d{4,}$/;
const DOR_UC = /^\d{3}$/;
const MUKEY = /^\d+$/;
const AREASYMBOL = /^[A-Z]{2}\d{3}$/;

function percent(v: unknown, path: string): number {
  const n = num(v, path);
  if (n < 0 || n > 100) throw new MapPackError(`${path} must be between 0 and 100`);
  return n;
}

function packSoils(v: unknown): PackSoils {
  const o = obj(v, 'soils');
  const areasymbol = str(o.areasymbol, 'soils.areasymbol');
  if (!AREASYMBOL.test(areasymbol)) throw new MapPackError('soils.areasymbol must look like FL121');
  const mapUnits = arr(o.map_units, 'soils.map_units').map((m, i) => {
    const path = `soils.map_units[${i}]`;
    const u = obj(m, path);
    const mukey = str(u.mukey, `${path}.mukey`);
    if (!MUKEY.test(mukey)) throw new MapPackError(`${path}.mukey must be digits`);
    return { mukey, musym: str(u.musym, `${path}.musym`) };
  });
  if (mapUnits.length === 0) throw new MapPackError('soils.map_units is empty');
  if (new Set(mapUnits.map((u) => u.mukey)).size !== mapUnits.length) {
    throw new MapPackError('soils.map_units has a repeated mukey');
  }
  return {
    areasymbol,
    surveyVersion: str(o.survey_version, 'soils.survey_version'),
    minCoveragePct: percent(o.min_coverage_pct, 'soils.min_coverage_pct'),
    mapUnits,
  };
}

function parcelSoils(v: unknown, path: string, mapUnits: readonly MapUnitRef[]): SoilShare[] {
  const a = arr(v, path);
  if (a.length === 0) throw new MapPackError(`${path} must have at least one map unit`);
  return a.map((s, j) => {
    const o = obj(s, `${path}[${j}]`);
    const mu = int(o.mu, `${path}[${j}].mu`);
    const unit = mapUnits[mu];
    if (mu < 0 || !unit) throw new MapPackError(`${path}[${j}].mu ${mu} is not in soils.map_units`);
    const pct = percent(o.pct, `${path}[${j}].pct`);
    if (pct === 0) throw new MapPackError(`${path}[${j}].pct must be positive`);
    return { mukey: unit.mukey, musym: unit.musym, pct };
  });
}

function parcel(v: unknown, i: number, width: number, mapUnits: readonly MapUnitRef[]): Parcel {
  const path = `parcels.items[${i}]`;
  const o = obj(v, path);
  const id = str(o.id, `${path}.id`);
  const expected = `P${String(i + 1).padStart(width, '0')}`;
  if (!PARCEL_ID.test(id) || id !== expected) throw new MapPackError(`${path}.id is ${id}, expected ${expected}`);
  const dorUc = str(o.dor_uc, `${path}.dor_uc`);
  if (!DOR_UC.test(dorUc)) throw new MapPackError(`${path}.dor_uc must be 3 digits`);
  const acres = num(o.acres, `${path}.acres`);
  if (acres <= 0) throw new MapPackError(`${path}.acres must be positive`);
  return {
    id,
    acres,
    dorUc,
    zoning: str(o.zoning, `${path}.zoning`),
    bbox: bbox(o.bbox, `${path}.bbox`),
    rings: rings(o.rings, `${path}.rings`),
    coveragePct: percent(o.coverage_pct, `${path}.coverage_pct`),
    soils: parcelSoils(o.soils, `${path}.soils`, mapUnits),
  };
}

function rules(v: unknown): EligibilityRules {
  const o = obj(v, 'eligibility_rules');
  if (o.basis !== 'interim_land_use') throw new MapPackError('eligibility_rules.basis must be interim_land_use');
  if (o.include !== 'selectable_only') throw new MapPackError('eligibility_rules.include must be selectable_only');
  const range = arr(o.agricultural_use_code_range, 'eligibility_rules.agricultural_use_code_range');
  if (range.length !== 2) throw new MapPackError('eligibility_rules.agricultural_use_code_range needs 2 integers');
  const lo = int(range[0], 'eligibility_rules.agricultural_use_code_range[0]');
  const hi = int(range[1], 'eligibility_rules.agricultural_use_code_range[1]');
  if (lo > hi) throw new MapPackError('eligibility_rules.agricultural_use_code_range is reversed');
  if (typeof o.exclude_municipalities !== 'boolean') {
    throw new MapPackError('eligibility_rules.exclude_municipalities must be a boolean');
  }
  return {
    basis: 'interim_land_use',
    include: 'selectable_only',
    agriculturalUseCodeRange: [lo, hi],
    minSelectableAcres: num(o.min_selectable_acres, 'eligibility_rules.min_selectable_acres'),
    excludeMunicipalities: o.exclude_municipalities,
    reviewFlag: str(o.review_flag, 'eligibility_rules.review_flag'),
  };
}

/** Check parsed map-pack JSON and return it typed, with rings decoded. */
export function loadMapPack(data: unknown): MapPack {
  const root = obj(data, 'root');
  if (root.format !== MAP_PACK_FORMAT) throw new MapPackError(`format must be ${MAP_PACK_FORMAT}`);
  if (root.format_version !== MAP_PACK_FORMAT_VERSION) {
    throw new MapPackError(
      `format_version ${String(root.format_version)} is not supported (expected ${MAP_PACK_FORMAT_VERSION})`,
    );
  }
  if (root.units !== 'm') throw new MapPackError('units must be m');
  const region = obj(root.region, 'region');
  const outline = obj(root.county_outline, 'county_outline');
  const reviewFlags = arr(root.review_flags, 'review_flags').map((f, i) => {
    const o = obj(f, `review_flags[${i}]`);
    return {
      id: str(o.id, `review_flags[${i}].id`),
      title: str(o.title, `review_flags[${i}].title`),
      status: str(o.status, `review_flags[${i}].status`),
    };
  });
  const eligibilityRules = rules(root.eligibility_rules);
  if (!reviewFlags.some((f) => f.id === eligibilityRules.reviewFlag)) {
    throw new MapPackError(`review flag ${eligibilityRules.reviewFlag} is not in review_flags`);
  }
  const parcelsNode = obj(root.parcels, 'parcels');
  const items = arr(parcelsNode.items, 'parcels.items');
  if (items.length === 0) throw new MapPackError('parcels.items is empty');
  if (parcelsNode.count !== items.length) throw new MapPackError('parcels.count does not match parcels.items');
  const width = Math.max(4, String(items.length).length);
  const soils = packSoils(root.soils);
  return {
    packVersion: str(root.pack_version, 'pack_version'),
    region: { id: str(region.id, 'region.id'), name: str(region.name, 'region.name') },
    crs: str(root.crs, 'crs'),
    disclaimer: str(root.disclaimer, 'disclaimer'),
    reviewFlags,
    countyOutline: {
      geoid: str(outline.geoid, 'county_outline.geoid'),
      bbox: bbox(outline.bbox, 'county_outline.bbox'),
      rings: rings(outline.rings, 'county_outline.rings'),
    },
    municipalities: arr(root.municipalities, 'municipalities').map((m, i) => {
      const o = obj(m, `municipalities[${i}]`);
      return {
        name: str(o.name, `municipalities[${i}].name`),
        bbox: bbox(o.bbox, `municipalities[${i}].bbox`),
        rings: rings(o.rings, `municipalities[${i}].rings`),
      };
    }),
    eligibilityRules,
    soils,
    parcels: items.map((p, i) => parcel(p, i, width, soils.mapUnits)),
    parcelProv: prov(parcelsNode.prov, 'parcels.prov'),
  };
}
