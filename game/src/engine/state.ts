/**
 * Game state and decisions (requirement F7).
 *
 * The state is a plain, immutable value. `applyDecision` is pure: it returns a
 * new state, or the same state with a rejection when the decision is invalid,
 * so invalid selections never enter the state. `replay` rebuilds a state from
 * a decision log; the same log always gives the same state.
 *
 * Parcel selection is a list so several parcels can be farmed later. For now
 * `maxParcels` is 1 (project-owner decision 2026-12-01): with a limit of 1, a
 * `selectParcel` replaces the current parcel instead of being rejected.
 */

import { evaluate, type Reason } from './eligibility';
import type { MapPack, Parcel } from './mappack';

export type GameMode = 'basic' | 'advanced';

export const STATE_VERSION = 1;
export const DEFAULT_MAX_PARCELS = 1;

export interface GameState {
  readonly version: typeof STATE_VERSION;
  readonly mode: GameMode;
  /** Region and version of the map pack the selection refers to. */
  readonly mapPack: { readonly region: string; readonly version: string };
  /** How many parcels the player may hold at once. */
  readonly maxParcels: number;
  /** Selected parcel IDs in the order chosen. */
  readonly selectedParcelIds: readonly string[];
  /** Parcels accepted with a restriction (for example non-intensive only), by ID. */
  readonly restrictions: Readonly<Record<string, readonly Reason[]>>;
}

export type Decision =
  | { readonly type: 'selectParcel'; readonly parcelId: string }
  | { readonly type: 'deselectParcel'; readonly parcelId: string }
  | { readonly type: 'clearSelection' }
  | { readonly type: 'setMode'; readonly mode: GameMode };

export type RejectionCode =
  | 'unknown_parcel'
  | 'parcel_blocked'
  | 'already_selected'
  | 'not_selected'
  | 'selection_limit'
  | 'unknown_decision';

export interface Rejection {
  readonly code: RejectionCode;
  readonly message: string;
  readonly reasons?: readonly Reason[];
}

export interface DecisionResult {
  readonly state: GameState;
  /** Present when the decision was rejected; `state` is then unchanged. */
  readonly rejection?: Rejection;
}

export interface NewGameOptions {
  readonly mode?: GameMode;
  readonly maxParcels?: number;
}

export function newGame(pack: MapPack, options: NewGameOptions = {}): GameState {
  const maxParcels = options.maxParcels ?? DEFAULT_MAX_PARCELS;
  if (!Number.isInteger(maxParcels) || maxParcels < 1) throw new Error('maxParcels must be a positive integer');
  return {
    version: STATE_VERSION,
    mode: options.mode ?? 'basic',
    mapPack: { region: pack.region.id, version: pack.packVersion },
    maxParcels,
    selectedParcelIds: [],
    restrictions: {},
  };
}

/** Parcel lookup by ID, built once per pack. */
export function parcelLookup(pack: MapPack): ReadonlyMap<string, Parcel> {
  return new Map(pack.parcels.map((p) => [p.id, p]));
}

const lookups = new WeakMap<MapPack, ReadonlyMap<string, Parcel>>();

function lookup(pack: MapPack): ReadonlyMap<string, Parcel> {
  let m = lookups.get(pack);
  if (!m) {
    m = parcelLookup(pack);
    lookups.set(pack, m);
  }
  return m;
}

function reject(state: GameState, code: RejectionCode, message: string, reasons?: readonly Reason[]): DecisionResult {
  return { state, rejection: reasons ? { code, message, reasons } : { code, message } };
}

function withoutKey<T>(rec: Readonly<Record<string, T>>, key: string): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(rec)) if (k !== key) out[k] = v;
  return out;
}

export function applyDecision(state: GameState, decision: Decision, pack: MapPack): DecisionResult {
  switch (decision.type) {
    case 'selectParcel': {
      const parcel = lookup(pack).get(decision.parcelId);
      if (!parcel) return reject(state, 'unknown_parcel', `No parcel ${decision.parcelId} in this map.`);
      if (state.selectedParcelIds.includes(parcel.id)) {
        return reject(state, 'already_selected', `${parcel.id} is already selected.`);
      }
      const e = evaluate(parcel, pack.eligibilityRules);
      if (e.status === 'blocked') {
        return reject(state, 'parcel_blocked', `${parcel.id} cannot be farmed.`, e.reasons);
      }
      const replacing = state.maxParcels === 1;
      if (!replacing && state.selectedParcelIds.length >= state.maxParcels) {
        return reject(state, 'selection_limit', `You can farm up to ${state.maxParcels} parcels.`);
      }
      const restricted = e.reasons.filter((r) => r.code === 'zoning_non_intensive_only');
      const base = replacing ? {} : state.restrictions;
      return {
        state: {
          ...state,
          selectedParcelIds: replacing ? [parcel.id] : [...state.selectedParcelIds, parcel.id],
          restrictions: restricted.length ? { ...base, [parcel.id]: restricted } : { ...base },
        },
      };
    }
    case 'deselectParcel': {
      if (!state.selectedParcelIds.includes(decision.parcelId)) {
        return reject(state, 'not_selected', `${decision.parcelId} is not selected.`);
      }
      return {
        state: {
          ...state,
          selectedParcelIds: state.selectedParcelIds.filter((id) => id !== decision.parcelId),
          restrictions: withoutKey(state.restrictions, decision.parcelId),
        },
      };
    }
    case 'clearSelection':
      return { state: { ...state, selectedParcelIds: [], restrictions: {} } };
    case 'setMode':
      return { state: { ...state, mode: decision.mode } };
    default: {
      const unknown: { type?: unknown } = decision;
      return reject(state, 'unknown_decision', `Unknown decision ${String(unknown.type)}.`);
    }
  }
}

export interface ReplayResult {
  readonly state: GameState;
  /** Rejected decisions with their position in the log. */
  readonly rejections: readonly { readonly index: number; readonly rejection: Rejection }[];
}

/** Rebuild the state from a decision log, starting from `newGame(pack, options)`. */
export function replay(pack: MapPack, log: readonly Decision[], options: NewGameOptions = {}): ReplayResult {
  let state = newGame(pack, options);
  const rejections: { index: number; rejection: Rejection }[] = [];
  log.forEach((d, index) => {
    const r = applyDecision(state, d, pack);
    state = r.state;
    if (r.rejection) rejections.push({ index, rejection: r.rejection });
  });
  return { state, rejections };
}

/** The selected parcels, in selection order. */
export function selectedParcels(state: GameState, pack: MapPack): Parcel[] {
  const m = lookup(pack);
  return state.selectedParcelIds.flatMap((id) => {
    const p = m.get(id);
    return p ? [p] : [];
  });
}
