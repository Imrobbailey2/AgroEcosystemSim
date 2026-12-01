/**
 * Which parcels the player may pick (requirement F4).
 *
 * The pipeline already writes only selectable parcels into the map pack
 * (decision 2026-12-01); the engine checks again so that a hand-edited pack,
 * a stale save or a future pack with more parcels can never put a blocked
 * parcel into the game state. Rules are data from the pack.
 *
 * Interim rule (review item `parcel-eligibility-interim`): DOR land-use code in
 * the agricultural range and at least the minimum acres; parcels inside a city
 * limit are blocked. Zoning districts (Suwannee County LDR) are applied when a
 * parcel has one; until the county layer arrives every parcel is 'unknown' and
 * eligibility is provisional.
 */

import type { EligibilityRules, Parcel } from './mappack';

export type EligibilityStatus = 'selectable' | 'restricted' | 'blocked';

export type ReasonCode =
  | 'not_agricultural_use_code'
  | 'under_min_acres'
  | 'in_municipality'
  | 'zoning_not_agricultural'
  | 'zoning_non_intensive_only'
  | 'provisional_land_use_rule';

export interface Reason {
  readonly code: ReasonCode;
  readonly message: string;
}

export interface Eligibility {
  readonly status: EligibilityStatus;
  /** Blocking or restricting reasons first, then notes (e.g. provisional). */
  readonly reasons: readonly Reason[];
}

export interface ParcelContext {
  /** True when the parcel lies inside a city limit (the map pack excludes these). */
  readonly inMunicipality?: boolean;
}

/**
 * Zoning districts once the county layer is available (LDR, see the design
 * note). Districts not listed here are blocked.
 */
export const ZONING_RULES: Readonly<Record<string, EligibilityStatus>> = {
  'A-1': 'selectable',
  'A-2': 'selectable',
  'ESA-1': 'restricted',
  'ESA-2': 'restricted',
};

export const UNKNOWN_ZONING = 'unknown';

export function evaluate(parcel: Parcel, rules: EligibilityRules, context: ParcelContext = {}): Eligibility {
  const blocking: Reason[] = [];
  const restricting: Reason[] = [];
  const notes: Reason[] = [];
  const [lo, hi] = rules.agriculturalUseCodeRange;
  const code = /^\d{3}$/.test(parcel.dorUc) ? Number(parcel.dorUc) : NaN;

  if (!(code >= lo && code <= hi)) {
    blocking.push({
      code: 'not_agricultural_use_code',
      message: `Land-use code ${parcel.dorUc} is not agricultural (${pad(lo)}-${pad(hi)}).`,
    });
  }
  if (parcel.acres < rules.minSelectableAcres) {
    blocking.push({
      code: 'under_min_acres',
      message: `${parcel.acres} acres is under the ${rules.minSelectableAcres}-acre minimum.`,
    });
  }
  if (rules.excludeMunicipalities && context.inMunicipality === true) {
    blocking.push({ code: 'in_municipality', message: 'Parcels inside a city limit cannot be farmed in the game.' });
  }

  if (parcel.zoning === UNKNOWN_ZONING) {
    notes.push({
      code: 'provisional_land_use_rule',
      message: 'Eligibility is provisional: it uses land-use codes, not zoning, until county zoning data is added.',
    });
  } else {
    const z = ZONING_RULES[parcel.zoning] ?? 'blocked';
    if (z === 'blocked') {
      blocking.push({
        code: 'zoning_not_agricultural',
        message: `Zoning district ${parcel.zoning} does not allow farming.`,
      });
    } else if (z === 'restricted') {
      restricting.push({
        code: 'zoning_non_intensive_only',
        message: `Zoning district ${parcel.zoning} allows non-intensive agriculture only.`,
      });
    }
  }

  const status: EligibilityStatus = blocking.length ? 'blocked' : restricting.length ? 'restricted' : 'selectable';
  return { status, reasons: [...blocking, ...restricting, ...notes] };
}

export function isSelectable(e: Eligibility): boolean {
  return e.status !== 'blocked';
}

function pad(n: number): string {
  return String(n).padStart(3, '0');
}
