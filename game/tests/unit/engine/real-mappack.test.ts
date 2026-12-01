// @vitest-environment node
/**
 * The committed Suwannee map pack loads in the engine and agrees with the
 * pipeline: every parcel is selectable, the stored bbox matches the rings, and
 * the area of the simplified shape is close to the recorded acres.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../../../src/engine/eligibility';
import { bboxOfRings, ParcelIndex, pointInPolygon, polygonAreaAcres } from '../../../src/engine/geo';
import { loadMapPack } from '../../../src/engine/mappack';
import { replay } from '../../../src/engine/state';

const PACK_URL = new URL('../../../../data/packs/suwannee-map-v0.1.0.json', import.meta.url);
const pack = loadMapPack(JSON.parse(readFileSync(PACK_URL, 'utf8')));

describe('suwannee-map-v0.1.0', () => {
  it('loads with anonymous IDs and the interim rules', () => {
    expect(pack.crs).toBe('EPSG:3086');
    expect(pack.parcels.length).toBeGreaterThan(1000);
    expect(pack.parcels.every((p) => /^P\d{4,}$/.test(p.id))).toBe(true);
    expect(pack.eligibilityRules.basis).toBe('interim_land_use');
    expect(pack.municipalities.map((m) => m.name).sort()).toEqual(['BRANFORD', 'LIVE OAK']);
  });

  it('every parcel is selectable under the pack rules', () => {
    const blocked = pack.parcels.filter((p) => evaluate(p, pack.eligibilityRules).status === 'blocked');
    expect(blocked.map((p) => p.id)).toEqual([]);
  });

  it('stored bboxes match the decoded rings', () => {
    const bad = pack.parcels.filter((p) => bboxOfRings(p.rings).join() !== p.bbox.join());
    expect(bad.map((p) => p.id)).toEqual([]);
  });

  it('simplified areas agree with the recorded acres overall', () => {
    // Recorded acres come from LND_SQFOOT (the appraiser's land area), not the
    // drawn shape, so single parcels can differ; the median ratio must be near 1.
    const ratios = pack.parcels.map((p) => polygonAreaAcres(p.rings) / p.acres).sort((a, b) => a - b);
    const median = ratios[Math.floor(ratios.length / 2)] ?? 0;
    expect(median).toBeGreaterThan(0.9);
    expect(median).toBeLessThan(1.1);
  });

  it('hit tests find the parcel under an inside point', () => {
    // Neighbours simplified separately can overlap by a few metres, so a point
    // may fall in two parcels; require the found parcel to contain the point
    // and to be the expected one almost always.
    const index = new ParcelIndex(pack.parcels);
    let checked = 0;
    let exact = 0;
    for (const p of pack.parcels.filter((_, i) => i % 25 === 0)) {
      const inside = interiorPoint(p.rings);
      if (!inside) continue;
      checked += 1;
      const found = index.parcelAt(inside[0], inside[1]);
      expect(found && pointInPolygon(found.rings, inside[0], inside[1])).toBe(true);
      if (found?.id === p.id) exact += 1;
    }
    expect(checked).toBeGreaterThan(100);
    expect(exact / checked).toBeGreaterThan(0.95);
  });

  it('a selection replays to the same state', () => {
    const first = pack.parcels[0]?.id ?? '';
    const log = [{ type: 'selectParcel', parcelId: first }] as const;
    expect(replay(pack, log).state.selectedParcelIds).toEqual([first]);
    expect(JSON.stringify(replay(pack, log).state)).toBe(JSON.stringify(replay(pack, log).state));
  });
});

/** A point strictly inside the polygon, searched from the bbox centre outwards. */
function interiorPoint(rings: Parameters<typeof pointInPolygon>[0]): [number, number] | null {
  const b = bboxOfRings(rings);
  const steps = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9];
  for (const fy of steps) {
    const y = b[1] + (b[3] - b[1]) * fy + 0.25;
    for (const fx of steps) {
      const x = b[0] + (b[2] - b[0]) * fx + 0.25;
      if (pointInPolygon(rings, x, y)) return [x, y];
    }
  }
  return null;
}
