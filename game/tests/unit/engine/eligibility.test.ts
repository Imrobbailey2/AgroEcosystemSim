import { describe, expect, it } from 'vitest';
import { evaluate, isSelectable } from '../../../src/engine/eligibility';
import { loadMapPack, type Parcel } from '../../../src/engine/mappack';
import { makePackJson } from './fixtures';

const pack = loadMapPack(makePackJson());
const rules = pack.eligibilityRules;
const base = pack.parcels[0] as Parcel;

function with_(changes: Partial<Parcel>): Parcel {
  return { ...base, ...changes };
}

describe('evaluate (interim land-use rule)', () => {
  it('accepts an agricultural parcel over 10 acres, flagged as provisional', () => {
    const e = evaluate(base, rules);
    expect(e.status).toBe('selectable');
    expect(isSelectable(e)).toBe(true);
    expect(e.reasons.map((r) => r.code)).toEqual(['provisional_land_use_rule']);
  });

  it('accepts both ends of the code range and exactly the minimum acres', () => {
    expect(evaluate(with_({ dorUc: '050', acres: 10 }), rules).status).toBe('selectable');
    expect(evaluate(with_({ dorUc: '069' }), rules).status).toBe('selectable');
  });

  it.each([
    ['049', 'not_agricultural_use_code'],
    ['070', 'not_agricultural_use_code'],
    ['001', 'not_agricultural_use_code'],
  ])('blocks land-use code %s with a reason', (dorUc, code) => {
    const e = evaluate(with_({ dorUc }), rules);
    expect(e.status).toBe('blocked');
    expect(isSelectable(e)).toBe(false);
    expect(e.reasons[0]?.code).toBe(code);
    expect(e.reasons[0]?.message).toContain(dorUc);
  });

  it('blocks a parcel under the minimum acres', () => {
    const e = evaluate(with_({ acres: 9.99 }), rules);
    expect(e.status).toBe('blocked');
    expect(e.reasons[0]?.code).toBe('under_min_acres');
  });

  it('blocks a parcel inside a city limit', () => {
    expect(evaluate(base, rules, { inMunicipality: true }).reasons[0]?.code).toBe('in_municipality');
    expect(evaluate(base, { ...rules, excludeMunicipalities: false }, { inMunicipality: true }).status).toBe(
      'selectable',
    );
  });

  it('lists every blocking reason', () => {
    const e = evaluate(with_({ dorUc: '001', acres: 2 }), rules, { inMunicipality: true });
    expect(e.reasons.map((r) => r.code)).toEqual([
      'not_agricultural_use_code',
      'under_min_acres',
      'in_municipality',
      'provisional_land_use_rule',
    ]);
  });
});

describe('evaluate (zoning, once the county layer is added)', () => {
  it.each([
    ['A-1', 'selectable'],
    ['A-2', 'selectable'],
    ['ESA-1', 'restricted'],
    ['ESA-2', 'restricted'],
    ['CSV', 'blocked'],
    ['RSF-1', 'blocked'],
    ['I', 'blocked'],
  ])('zoning %s is %s', (zoning, status) => {
    const e = evaluate(with_({ zoning }), rules);
    expect(e.status).toBe(status);
    expect(e.reasons.some((r) => r.code === 'provisional_land_use_rule')).toBe(false);
  });

  it('a restricted parcel is still selectable and says why', () => {
    const e = evaluate(with_({ zoning: 'ESA-1' }), rules);
    expect(isSelectable(e)).toBe(true);
    expect(e.reasons[0]?.code).toBe('zoning_non_intensive_only');
  });
});
