/** Filtering, sorting and paging for the keyboard parcel list (requirement F6). */

import type { Parcel } from '../../engine';
import { LAND_USE_GROUPS } from './landUse';

export type ParcelSort = 'id' | 'acres-desc' | 'acres-asc';

export interface ParcelFilter {
  /** Case-insensitive part of the parcel ID, e.g. "12" or "p0012". */
  readonly idQuery: string;
  readonly minAcres: number | null;
  readonly maxAcres: number | null;
  /** A LAND_USE_GROUPS id, or '' for all. */
  readonly groupId: string;
  readonly sort: ParcelSort;
}

export const DEFAULT_FILTER: ParcelFilter = { idQuery: '', minAcres: null, maxAcres: null, groupId: '', sort: 'id' };

export const PAGE_SIZE = 50;

/** Parse an acreage field: blank or invalid gives null (no limit). */
export function parseAcres(text: string): number | null {
  const t = text.trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function filterParcels(parcels: readonly Parcel[], f: ParcelFilter): Parcel[] {
  const q = f.idQuery.trim().toUpperCase();
  const group = LAND_USE_GROUPS.find((g) => g.id === f.groupId);
  const out = parcels.filter((p) => {
    if (q && !p.id.toUpperCase().includes(q)) return false;
    if (f.minAcres !== null && p.acres < f.minAcres) return false;
    if (f.maxAcres !== null && p.acres > f.maxAcres) return false;
    if (group) {
      const n = Number(p.dorUc);
      if (!(n >= group.codes[0] && n <= group.codes[1])) return false;
    }
    return true;
  });
  if (f.sort === 'acres-desc') out.sort((a, b) => b.acres - a.acres || compareId(a, b));
  else if (f.sort === 'acres-asc') out.sort((a, b) => a.acres - b.acres || compareId(a, b));
  else out.sort(compareId);
  return out;
}

function compareId(a: Parcel, b: Parcel): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export interface Page<T> {
  readonly items: readonly T[];
  /** Zero-based page number after clamping. */
  readonly page: number;
  readonly pageCount: number;
  readonly total: number;
  /** One-based positions of the first and last item shown (0 when empty). */
  readonly first: number;
  readonly last: number;
}

export function pageOf<T>(items: readonly T[], page: number, size = PAGE_SIZE): Page<T> {
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const p = Math.min(Math.max(0, Math.floor(page)), pageCount - 1);
  const slice = items.slice(p * size, p * size + size);
  return {
    items: slice,
    page: p,
    pageCount,
    total,
    first: total ? p * size + 1 : 0,
    last: p * size + slice.length,
  };
}
