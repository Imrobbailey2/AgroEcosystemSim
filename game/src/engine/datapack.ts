/**
 * Data pack loader (Increment 4a, step 3).
 *
 * Checks parsed JSON from `data/packs/<region>-v<version>.json` (format
 * `agroeco-datapack` v2, see `schemas/datapack.schema.json`) at runtime and
 * returns the parts the game uses so far: the soil units (requirements F3,
 * F5) and the tenure options (F6). The pipeline validates the full pack
 * against the schema; this loader checks only what the engine relies on and
 * throws a `DataPackError` naming the first problem found.
 */

import type { MapPack } from './mappack';

export const DATA_PACK_FORMAT = 'agroeco-datapack';
export const DATA_PACK_FORMAT_VERSION = 2;

export type TenureId = 'owned' | 'rented';

export const TENURE_IDS: readonly TenureId[] = ['owned', 'rented'];

/** One SSURGO map unit with the properties the farm screens show. */
export interface SoilUnit {
  /** Pack ID, e.g. fl121-43. */
  readonly id: string;
  readonly mukey: string;
  readonly musym: string;
  /** Map-unit name, e.g. "Blanton-Foxworth-Alpin complex, 0 to 5 percent slopes". */
  readonly muname: string;
  /** False for non-soil units (farmable rule A: 99 Water, 61 Udorthents-Pits, 83 Urban land). */
  readonly farmable: boolean;
  /** Dominant component name, e.g. Blanton. */
  readonly componentName: string | null;
  readonly drainageClass: string | null;
  /** Plant-available water in the top 100 cm, mm. Always a number for farmable units. */
  readonly tawMmTop100cm: number | null;
}

export interface DataPack {
  readonly packVersion: string;
  readonly region: { readonly id: string; readonly name: string };
  /** Every map unit in the survey area, in pack order (by mukey). */
  readonly soilUnits: readonly SoilUnit[];
  /** Tenure options present in the pack. */
  readonly tenureIds: readonly TenureId[];
}

export class DataPackError extends Error {
  constructor(message: string) {
    super(`data pack: ${message}`);
    this.name = 'DataPackError';
  }
}

type Obj = Record<string, unknown>;

function obj(v: unknown, path: string): Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new DataPackError(`${path} must be an object`);
  return v as Obj;
}

function str(v: unknown, path: string): string {
  if (typeof v !== 'string' || v.length === 0) throw new DataPackError(`${path} must be a non-empty string`);
  return v;
}

function arr(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) throw new DataPackError(`${path} must be an array`);
  return v;
}

function optStr(v: unknown, path: string): string | null {
  if (v === null || v === undefined) return null;
  return str(v, path);
}

const MUKEY = /^\d+$/;
const UNIT_ID = /^[a-z0-9-]+$/;

function soilUnit(v: unknown, i: number): SoilUnit {
  const path = `soil_units[${i}]`;
  const o = obj(v, path);
  const id = str(o.id, `${path}.id`);
  if (!UNIT_ID.test(id)) throw new DataPackError(`${path}.id must be lower-case letters, digits and hyphens`);
  const mukey = str(o.mukey, `${path}.mukey`);
  if (!MUKEY.test(mukey)) throw new DataPackError(`${path}.mukey must be digits`);
  if (typeof o.farmable !== 'boolean') throw new DataPackError(`${path}.farmable must be a boolean`);
  const layers = arr(o.layers, `${path}.layers`);
  const taw = o.taw_mm_top_100cm;
  if (taw !== null && (typeof taw !== 'number' || !Number.isFinite(taw) || taw < 0)) {
    throw new DataPackError(`${path}.taw_mm_top_100cm must be a non-negative number or null`);
  }
  if (o.farmable) {
    if (layers.length === 0) throw new DataPackError(`${path} is farmable but has no layers`);
    if (taw === null) throw new DataPackError(`${path} is farmable but has no plant-available water`);
  }
  const dominant = o.dominant_component === null ? null : obj(o.dominant_component, `${path}.dominant_component`);
  return {
    id,
    mukey,
    musym: str(o.musym, `${path}.musym`),
    muname: str(o.muname, `${path}.muname`),
    farmable: o.farmable,
    componentName: dominant ? optStr(dominant.name, `${path}.dominant_component.name`) : null,
    drainageClass: dominant ? optStr(dominant.drainage_class, `${path}.dominant_component.drainage_class`) : null,
    tawMmTop100cm: taw as number | null,
  };
}

function tenureId(v: unknown, i: number): TenureId {
  const id = obj(v, `tenure_options[${i}]`).id;
  const known = TENURE_IDS.find((t) => t === id);
  if (!known) throw new DataPackError(`tenure_options[${i}].id must be owned or rented`);
  return known;
}

/** Check parsed data-pack JSON and return the parts the game uses, typed. */
export function loadDataPack(data: unknown): DataPack {
  const root = obj(data, 'root');
  if (root.format !== DATA_PACK_FORMAT) throw new DataPackError(`format must be ${DATA_PACK_FORMAT}`);
  if (root.format_version !== DATA_PACK_FORMAT_VERSION) {
    throw new DataPackError(
      `format_version ${String(root.format_version)} is not supported (expected ${DATA_PACK_FORMAT_VERSION})`,
    );
  }
  const region = obj(root.region, 'region');
  const soilUnits = arr(root.soil_units, 'soil_units').map(soilUnit);
  if (soilUnits.length === 0) throw new DataPackError('soil_units is empty');
  if (new Set(soilUnits.map((u) => u.mukey)).size !== soilUnits.length) {
    throw new DataPackError('soil_units has a repeated mukey');
  }
  if (new Set(soilUnits.map((u) => u.id)).size !== soilUnits.length) {
    throw new DataPackError('soil_units has a repeated id');
  }
  if (!soilUnits.some((u) => u.farmable)) throw new DataPackError('soil_units has no farmable unit');
  const tenureIds = arr(root.tenure_options, 'tenure_options').map(tenureId);
  if (new Set(tenureIds).size !== tenureIds.length) throw new DataPackError('tenure_options has a repeated id');
  return {
    packVersion: str(root.pack_version, 'pack_version'),
    region: { id: str(region.id, 'region.id'), name: str(region.name, 'region.name') },
    soilUnits,
    tenureIds,
  };
}

const unitIndexes = new WeakMap<DataPack, ReadonlyMap<string, SoilUnit>>();

/** Soil units by mukey, built once per pack. */
export function soilUnitsByMukey(data: DataPack): ReadonlyMap<string, SoilUnit> {
  let m = unitIndexes.get(data);
  if (!m) {
    m = new Map(data.soilUnits.map((u) => [u.mukey, u]));
    unitIndexes.set(data, m);
  }
  return m;
}

/**
 * Check that a map pack and a data pack belong together: same region, and
 * every map unit on a parcel has soil properties in the data pack. Throws a
 * `DataPackError` listing the missing map units.
 */
export function checkPackPair(map: MapPack, data: DataPack): void {
  if (map.region.id !== data.region.id) {
    throw new DataPackError(`region ${data.region.id} does not match the map pack region ${map.region.id}`);
  }
  const units = soilUnitsByMukey(data);
  const missing = map.soils.mapUnits.filter((u) => !units.has(u.mukey)).map((u) => `${u.musym} (${u.mukey})`);
  if (missing.length) throw new DataPackError(`map units missing from soil_units: ${missing.join(', ')}`);
}
