import { describe, expect, it } from 'vitest';
import { loadMapPack } from '../../../src/engine/mappack';
import {
  applyDecision,
  type Decision,
  newGame,
  replay,
  selectedParcels,
  type GameState,
} from '../../../src/engine/state';
import { makePackJson, square } from './fixtures';

// P0005 is blocked (residential code) so the engine must refuse it even though
// the pipeline would never write it into a real pack.
const pack = loadMapPack(
  makePackJson([
    { rings: [square(0, 2000, 300)], dorUc: '050' },
    { rings: [square(1000, 2000, 300)], dorUc: '062' },
    { rings: [square(0, 0, 300)], dorUc: '056', zoning: 'ESA-1' },
    { rings: [square(1000, 0, 300)], dorUc: '055' },
    { rings: [square(2000, 0, 300)], dorUc: '001' },
  ]),
);

function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(deepFreeze);
    Object.freeze(v);
  }
  return v;
}

describe('newGame', () => {
  it('starts in basic mode with nothing selected and a 1-parcel limit', () => {
    const s = newGame(pack);
    expect(s).toEqual({
      version: 2,
      mode: 'basic',
      mapPack: { region: 'suwannee', version: '0.1.0' },
      maxParcels: 1,
      selectedParcelIds: [],
      restrictions: {},
      farm: null,
    });
  });

  it('rejects a non-positive parcel limit', () => {
    expect(() => newGame(pack, { maxParcels: 0 })).toThrow();
    expect(() => newGame(pack, { maxParcels: 1.5 })).toThrow();
  });
});

describe('applyDecision with one parcel (current game)', () => {
  it('selects a parcel', () => {
    const r = applyDecision(newGame(pack), { type: 'selectParcel', parcelId: 'P0001' }, pack);
    expect(r.rejection).toBeUndefined();
    expect(r.state.selectedParcelIds).toEqual(['P0001']);
  });

  it('selecting another parcel replaces the first', () => {
    const s1 = applyDecision(newGame(pack), { type: 'selectParcel', parcelId: 'P0001' }, pack).state;
    const r = applyDecision(s1, { type: 'selectParcel', parcelId: 'P0002' }, pack);
    expect(r.rejection).toBeUndefined();
    expect(r.state.selectedParcelIds).toEqual(['P0002']);
  });

  it('rejects a blocked parcel with the eligibility reasons and leaves the state unchanged', () => {
    const s0 = deepFreeze(applyDecision(newGame(pack), { type: 'selectParcel', parcelId: 'P0001' }, pack).state);
    const r = applyDecision(s0, { type: 'selectParcel', parcelId: 'P0005' }, pack);
    expect(r.rejection?.code).toBe('parcel_blocked');
    expect(r.rejection?.reasons?.[0]?.code).toBe('not_agricultural_use_code');
    expect(r.state).toBe(s0);
  });

  it('rejects an unknown parcel', () => {
    const s0 = newGame(pack);
    const r = applyDecision(s0, { type: 'selectParcel', parcelId: '12-34-56-0001' }, pack);
    expect(r.rejection?.code).toBe('unknown_parcel');
    expect(r.state).toBe(s0);
  });

  it('records restrictions for a restricted parcel and drops them when replaced', () => {
    const s1 = applyDecision(newGame(pack), { type: 'selectParcel', parcelId: 'P0003' }, pack).state;
    expect(s1.restrictions.P0003?.[0]?.code).toBe('zoning_non_intensive_only');
    const s2 = applyDecision(s1, { type: 'selectParcel', parcelId: 'P0001' }, pack).state;
    expect(s2.restrictions).toEqual({});
  });

  it('deselect, clear and mode changes', () => {
    const s1 = applyDecision(newGame(pack), { type: 'selectParcel', parcelId: 'P0001' }, pack).state;
    expect(applyDecision(s1, { type: 'deselectParcel', parcelId: 'P0001' }, pack).state.selectedParcelIds).toEqual([]);
    expect(applyDecision(s1, { type: 'deselectParcel', parcelId: 'P0002' }, pack).rejection?.code).toBe('not_selected');
    expect(applyDecision(s1, { type: 'clearSelection' }, pack).state.selectedParcelIds).toEqual([]);
    expect(applyDecision(s1, { type: 'setMode', mode: 'advanced' }, pack).state.mode).toBe('advanced');
  });

  it('never mutates the previous state', () => {
    const s0 = deepFreeze(newGame(pack));
    const log: Decision[] = [
      { type: 'selectParcel', parcelId: 'P0003' },
      { type: 'setMode', mode: 'advanced' },
      { type: 'deselectParcel', parcelId: 'P0003' },
      { type: 'clearSelection' },
    ];
    let s: GameState = s0;
    for (const d of log) s = deepFreeze(applyDecision(s, d, pack).state);
    expect(s0.selectedParcelIds).toEqual([]);
  });

  it('rejects an unknown decision type', () => {
    const bad = { type: 'buyTractor' } as unknown as Decision;
    expect(applyDecision(newGame(pack), bad, pack).rejection?.code).toBe('unknown_decision');
  });
});

describe('applyDecision with several parcels (later)', () => {
  const opts = { maxParcels: 2 };

  it('adds parcels up to the limit, then rejects', () => {
    const r = replay(
      pack,
      [
        { type: 'selectParcel', parcelId: 'P0001' },
        { type: 'selectParcel', parcelId: 'P0003' },
        { type: 'selectParcel', parcelId: 'P0004' },
      ],
      opts,
    );
    expect(r.state.selectedParcelIds).toEqual(['P0001', 'P0003']);
    expect(Object.keys(r.state.restrictions)).toEqual(['P0003']);
    expect(r.rejections).toEqual([
      { index: 2, rejection: { code: 'selection_limit', message: 'You can farm up to 2 parcels.' } },
    ]);
  });

  it('rejects selecting the same parcel twice and removes restrictions on deselect', () => {
    const r = replay(
      pack,
      [
        { type: 'selectParcel', parcelId: 'P0003' },
        { type: 'selectParcel', parcelId: 'P0003' },
        { type: 'selectParcel', parcelId: 'P0001' },
        { type: 'deselectParcel', parcelId: 'P0003' },
      ],
      opts,
    );
    expect(r.rejections.map((x) => x.rejection.code)).toEqual(['already_selected']);
    expect(r.state.selectedParcelIds).toEqual(['P0001']);
    expect(r.state.restrictions).toEqual({});
  });
});

describe('replay', () => {
  const log: Decision[] = [
    { type: 'selectParcel', parcelId: 'P0002' },
    { type: 'selectParcel', parcelId: 'P0005' },
    { type: 'setMode', mode: 'advanced' },
    { type: 'selectParcel', parcelId: 'P0004' },
  ];

  it('gives an identical state for the same log', () => {
    const a = replay(pack, log);
    const b = replay(pack, JSON.parse(JSON.stringify(log)) as Decision[]);
    expect(JSON.stringify(b.state)).toBe(JSON.stringify(a.state));
    expect(a.state.selectedParcelIds).toEqual(['P0004']);
    expect(a.state.mode).toBe('advanced');
  });

  it('keeps rejected decisions out of the state and reports them', () => {
    const r = replay(pack, log);
    expect(r.rejections.map((x) => [x.index, x.rejection.code])).toEqual([[1, 'parcel_blocked']]);
    expect(r.state.selectedParcelIds).not.toContain('P0005');
  });

  it('selectedParcels returns parcel records in order', () => {
    const r = replay(pack, [{ type: 'selectParcel', parcelId: 'P0001' }, { type: 'selectParcel', parcelId: 'P0004' }], {
      maxParcels: 3,
    });
    expect(selectedParcels(r.state, pack).map((p) => p.dorUc)).toEqual(['050', '055']);
  });
});
