/**
 * Soil data for the screens (Increment 4a, step 4): the data pack's load
 * state, and the wording used for soils, shares and plant-available water.
 */

import type { DataPack, SoilUnit } from '../../engine';

/** The data pack as the screens see it; it loads separately from the map. */
export type SoilDataState =
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'ready'; readonly data: DataPack };

/** A soil share as a percentage, at most one decimal: "70.7%". */
export function formatPct(pct: number): string {
  return `${pct.toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;
}

/** Field acres keep two decimals so the two fields visibly add up to the parcel. */
export function formatFieldAcres(acres: number): string {
  return acres.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Map-unit symbol and name, e.g. "43 Blanton-Foxworth-Alpin complex, 0 to 5 percent slopes". */
export function soilLabel(unit: Pick<SoilUnit, 'musym' | 'muname'>): string {
  return `${unit.musym} ${unit.muname}`;
}

/** Plant-available water in the top 100 cm, in millimetres and inches. */
export function formatWater(mm: number | null): string {
  if (mm === null) return 'Not recorded';
  return `${Math.round(mm)} mm (${(mm / 25.4).toFixed(1)} in)`;
}
