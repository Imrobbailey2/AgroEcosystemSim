/**
 * Plain-language names for the Florida Department of Revenue agricultural
 * land-use codes 050-069 carried on each parcel (`dor_uc`).
 *
 * Source: Florida DOR land-use codes as published by the Manatee County
 * Property Appraiser ("DOR LAND USE CODES",
 * https://www.manateepao.gov/data/downloads/DOR%20LAND%20USE%20CODES.pdf),
 * checked against the Hernando County Property Appraiser copy
 * (https://hernandopa-fl.us/forms/DOR%20CODES.pdf), 2026-12-01.
 */

export const LAND_USE_LABELS: Readonly<Record<number, string>> = {
  50: 'Improved agricultural',
  51: 'Cropland, soil capability Class I',
  52: 'Cropland, soil capability Class II',
  53: 'Cropland, soil capability Class III',
  54: 'Timberland, site index 90 and above',
  55: 'Timberland, site index 80 to 89',
  56: 'Timberland, site index 70 to 79',
  57: 'Timberland, site index 60 to 69',
  58: 'Timberland, site index 50 to 59',
  59: 'Timberland not classified by site index to pines',
  60: 'Grazing land, soil capability Class I',
  61: 'Grazing land, soil capability Class II',
  62: 'Grazing land, soil capability Class III',
  63: 'Grazing land, soil capability Class IV',
  64: 'Grazing land, soil capability Class V',
  65: 'Grazing land, soil capability Class VI',
  66: 'Orchard groves, citrus, etc.',
  67: 'Poultry, bees, tropical fish, rabbits, etc.',
  68: 'Dairies, feed lots',
  69: 'Ornamentals, miscellaneous agricultural',
};

export interface LandUseGroup {
  readonly id: string;
  readonly label: string;
  /** Inclusive code range. */
  readonly codes: readonly [number, number];
}

/** Groups used by the parcel-list filter. */
export const LAND_USE_GROUPS: readonly LandUseGroup[] = [
  { id: 'improved', label: 'Improved agricultural', codes: [50, 50] },
  { id: 'cropland', label: 'Cropland', codes: [51, 53] },
  { id: 'timberland', label: 'Timberland', codes: [54, 59] },
  { id: 'grazing', label: 'Grazing land', codes: [60, 65] },
  { id: 'orchards', label: 'Orchards and groves', codes: [66, 66] },
  { id: 'animals', label: 'Poultry, bees, dairies and feed lots', codes: [67, 68] },
  { id: 'ornamentals', label: 'Ornamentals and other agriculture', codes: [69, 69] },
];

function codeNumber(dorUc: string): number {
  return /^\d{1,3}$/.test(dorUc) ? Number(dorUc) : NaN;
}

/** Plain-language name for a land-use code, or a fallback naming the code. */
export function landUseLabel(dorUc: string): string {
  return LAND_USE_LABELS[codeNumber(dorUc)] ?? `Land-use code ${dorUc}`;
}

/** The filter group a land-use code belongs to, if any. */
export function landUseGroup(dorUc: string): LandUseGroup | undefined {
  const n = codeNumber(dorUc);
  return LAND_USE_GROUPS.find((g) => n >= g.codes[0] && n <= g.codes[1]);
}
