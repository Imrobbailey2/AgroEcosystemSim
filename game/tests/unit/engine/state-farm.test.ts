import { describe, expect, it } from 'vitest';
import { loadDataPack } from '../../../src/engine/datapack';
import { loadMapPack } from '../../../src/engine/mappack';
import {
  applyDecision,
  type Decision,
  type GameState,
  migrateState,
  newGame,
  replay,
  StateError,
  STATE_VERSION,
} from '../../../src/engine/state';
import { makeDataPackJson, makePackJson, square } from './fixtures';

// P0001: soils B 60% / A 40%. P0002: water only (cannot be farmed). P0003: A only.
const pack = loadMapPack(
  makePackJson([
    { rings: [square(0, 2000, 300)], acres: 50, soils: [{ mu: 1, pct: 60 }, { mu: 0, pct: 40 }] },
    { rings: [square(1000, 2000, 300)], acres: 20, soils: [{ mu: 2, pct: 100 }] },
    { rings: [square(0, 0, 300)], acres: 22.24, soils: [{ mu: 0, pct: 100 }] },
  ]),
);
const data = loadDataPack(makeDataPackJson());

function run(log: Decision[]) {
  return replay(pack, log, {}, data);
}

const farmP1: Decision[] = [
  { type: 'selectParcel', parcelId: 'P0001' },
  { type: 'establishFarm', parcelId: 'P0001' },
];

describe('establishFarm', () => {
  it('turns the selected parcel into a farm with 2 fields (F4)', () => {
    const r = run(farmP1);
    expect(r.rejections).toEqual([]);
    expect(r.state.farm).toEqual({
      parcelId: 'P0001',
      tenure: null,
      fields: [
        { id: 'F1', mukey: '200', acres: 30 },
        { id: 'F2', mukey: '100', acres: 20 },
      ],
    });
  });

  it('rejects a parcel that is not selected', () => {
    const r = run([{ type: 'establishFarm', parcelId: 'P0001' }]);
    expect(r.rejections.map((x) => x.rejection.code)).toEqual(['not_selected']);
    expect(r.state.farm).toBeNull();
  });

  it('rejects an unknown parcel', () => {
    const r = run([{ type: 'establishFarm', parcelId: 'P9999' }]);
    expect(r.rejections.map((x) => x.rejection.code)).toEqual(['unknown_parcel']);
  });

  it('rejects a parcel with no farmable soil and leaves the selection', () => {
    const r = run([
      { type: 'selectParcel', parcelId: 'P0002' },
      { type: 'establishFarm', parcelId: 'P0002' },
    ]);
    expect(r.rejections.map((x) => x.rejection.code)).toEqual(['no_farmable_soil']);
    expect(r.state.farm).toBeNull();
    expect(r.state.selectedParcelIds).toEqual(['P0002']);
  });

  it('rejects a second farm', () => {
    const r = run([...farmP1, { type: 'establishFarm', parcelId: 'P0001' }]);
    expect(r.rejections.map((x) => x.rejection.code)).toEqual(['farm_established']);
  });

  it('needs the data pack', () => {
    const s1 = applyDecision(newGame(pack), { type: 'selectParcel', parcelId: 'P0001' }, pack).state;
    const r = applyDecision(s1, { type: 'establishFarm', parcelId: 'P0001' }, pack);
    expect(r.rejection?.code).toBe('no_data_pack');
    expect(r.state).toBe(s1);
  });
});

describe('selection is locked once the farm exists (D7)', () => {
  it.each<[string, Decision]>([
    ['select another parcel', { type: 'selectParcel', parcelId: 'P0003' }],
    ['deselect the farm parcel', { type: 'deselectParcel', parcelId: 'P0001' }],
    ['clear the selection', { type: 'clearSelection' }],
  ])('rejects: %s', (_name, decision) => {
    const before = run(farmP1).state;
    const r = applyDecision(before, decision, pack, data);
    expect(r.rejection?.code).toBe('farm_established');
    expect(r.rejection?.message).toMatch(/P0001/);
    expect(r.state).toBe(before);
  });

  it('still allows a mode change', () => {
    const r = applyDecision(run(farmP1).state, { type: 'setMode', mode: 'advanced' }, pack, data);
    expect(r.rejection).toBeUndefined();
    expect(r.state.mode).toBe('advanced');
  });
});

describe('setTenure (F6)', () => {
  it('sets and changes owned or rented', () => {
    const r = run([...farmP1, { type: 'setTenure', tenure: 'rented' }, { type: 'setTenure', tenure: 'owned' }]);
    expect(r.rejections).toEqual([]);
    expect(r.state.farm?.tenure).toBe('owned');
  });

  it('rejects before a farm exists', () => {
    expect(run([{ type: 'setTenure', tenure: 'owned' }]).rejections[0]?.rejection.code).toBe('no_farm');
  });

  it('rejects an unknown tenure from a saved log', () => {
    const bad = JSON.parse('{"type":"setTenure","tenure":"leased"}') as Decision;
    const r = run([...farmP1, bad]);
    expect(r.rejections.map((x) => x.rejection.code)).toEqual(['unknown_tenure']);
    expect(r.state.farm?.tenure).toBeNull();
  });

  it('rejects a tenure the data pack does not offer', () => {
    const json = makeDataPackJson();
    json.tenure_options = [{ id: 'owned' }];
    const ownedOnly = loadDataPack(json);
    const r = replay(pack, [...farmP1, { type: 'setTenure', tenure: 'rented' }], {}, ownedOnly);
    expect(r.rejections.map((x) => x.rejection.code)).toEqual(['unknown_tenure']);
  });
});

describe('replay and migration (F12)', () => {
  const log: Decision[] = [
    { type: 'selectParcel', parcelId: 'P0002' },
    { type: 'establishFarm', parcelId: 'P0002' },
    { type: 'selectParcel', parcelId: 'P0003' },
    { type: 'establishFarm', parcelId: 'P0003' },
    { type: 'setTenure', tenure: 'rented' },
    { type: 'selectParcel', parcelId: 'P0001' },
  ];

  it('gives an identical state for the same log', () => {
    const a = run(log);
    const b = run(JSON.parse(JSON.stringify(log)) as Decision[]);
    expect(JSON.stringify(b.state)).toBe(JSON.stringify(a.state));
    expect(a.state.farm?.parcelId).toBe('P0003');
    expect(a.state.farm?.fields.map((f) => f.acres)).toEqual([11.12, 11.12]);
    expect(a.rejections.map((x) => [x.index, x.rejection.code])).toEqual([
      [1, 'no_farmable_soil'],
      [5, 'farm_established'],
    ]);
  });

  it('migrates a version 1 state to version 2 with no farm', () => {
    const v1 = {
      version: 1,
      mode: 'basic',
      mapPack: { region: 'suwannee', version: '0.1.0' },
      maxParcels: 1,
      selectedParcelIds: ['P0001'],
      restrictions: {},
    };
    const s: GameState = migrateState(JSON.parse(JSON.stringify(v1)));
    expect(s).toEqual({ ...v1, version: STATE_VERSION, farm: null });
    // The migrated state accepts the new decisions.
    expect(applyDecision(s, { type: 'establishFarm', parcelId: 'P0001' }, pack, data).state.farm?.parcelId).toBe('P0001');
  });

  it('returns a current state unchanged', () => {
    const s = run(farmP1).state;
    expect(migrateState(s)).toBe(s);
  });

  it('rejects anything else', () => {
    expect(() => migrateState(null)).toThrow(StateError);
    expect(() => migrateState({ version: 3 })).toThrow(/version 3 is not supported/);
    expect(() => migrateState([])).toThrow(/must be an object/);
  });
});
