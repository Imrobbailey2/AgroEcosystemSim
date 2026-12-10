import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/preact';
import { MapScreen } from '../../../src/ui/map/MapScreen';
import { DEFAULT_PARCELS, makeDataPackJson, makePackJson, type SoilSpec } from '../engine/fixtures';

afterEach(cleanup);

const loadFixture = () => Promise.resolve(makePackJson());
const loadDataFixture = () => Promise.resolve(makeDataPackJson());

async function renderLoaded() {
  const view = render(<MapScreen loadPack={loadFixture} loadData={loadDataFixture} />);
  await screen.findByText(/Showing 1-4 of 4 parcels/);
  return view;
}

function status(): HTMLElement {
  const el = document.querySelector('.announcement');
  if (!(el instanceof HTMLElement)) throw new Error('announcement region missing');
  return el;
}

describe('MapScreen', () => {
  it('shows a loading message, then the map, list and disclaimer', async () => {
    const { container } = render(<MapScreen loadPack={loadFixture} loadData={loadDataFixture} />);
    expect(screen.getByRole('status').textContent).toMatch(/Loading the county map/);
    await screen.findByText(/Showing 1-4 of 4 parcels/);
    expect(screen.getByText('Real shapes, not real listings.')).toBeDefined();
    expect(container.querySelectorAll('[data-parcel]')).toHaveLength(4);
    expect(screen.getByRole('img', { name: /farm parcels/ })).toBeDefined();
  });

  it('reports a map pack that fails to load', async () => {
    render(<MapScreen loadPack={() => Promise.resolve({ format: 'something-else' })} loadData={loadDataFixture} />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/could not be loaded/);
  });

  it('filters the list by parcel ID', async () => {
    await renderLoaded();
    fireEvent.input(screen.getByLabelText('Parcel ID contains'), { target: { value: '0003' } });
    await screen.findByText(/Showing 1-1 of 1 parcels/);
    const list = document.querySelector('.parcel-results');
    expect(list?.textContent).toContain('P0003');
    expect(list?.textContent).not.toContain('P0001');
  });

  it('selects a parcel from the list and marks it on the map and in the list', async () => {
    const { container } = await renderLoaded();
    fireEvent.click(screen.getByRole('button', { name: 'Select P0002' }));
    expect(status().textContent).toBe('P0002 is now your farm.');
    expect(container.querySelector('[data-selected="P0002"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Deselect P0002' })).toBeDefined();
    expect(document.querySelector('.parcel-results .is-selected')?.textContent).toContain('your farm');
  });

  it('replaces the farm when another parcel is selected (one parcel for now)', async () => {
    const { container } = await renderLoaded();
    fireEvent.click(screen.getByRole('button', { name: 'Select P0001' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select P0004' }));
    expect(status().textContent).toBe('P0004 is now your farm. P0001 is no longer selected.');
    expect(container.querySelectorAll('[data-selected]')).toHaveLength(1);
    expect(container.querySelector('[data-selected="P0004"]')).not.toBeNull();
  });

  it('deselects a parcel', async () => {
    const { container } = await renderLoaded();
    fireEvent.click(screen.getByRole('button', { name: 'Select P0001' }));
    fireEvent.click(screen.getByRole('button', { name: 'Deselect P0001' }));
    expect(status().textContent).toBe('P0001 is no longer selected.');
    expect(container.querySelectorAll('[data-selected]')).toHaveLength(0);
  });

  it('shows details from the list, moves focus there, and notes provisional eligibility', async () => {
    await renderLoaded();
    fireEvent.click(screen.getByRole('button', { name: 'Details for P0002' }));
    const heading = await screen.findByRole('heading', { name: 'Parcel P0002' });
    await new Promise((r) => setTimeout(r, 0));
    expect(document.activeElement).toBe(heading);
    const details = heading.closest('section');
    if (!details) throw new Error('details section missing');
    const d = within(details);
    expect(d.getByText(/Grazing land, soil capability Class III/)).toBeDefined();
    expect(d.getByText('Not yet available')).toBeDefined();
    expect(d.getByText(/Eligibility is provisional/)).toBeDefined();
    fireEvent.click(d.getByRole('button', { name: 'Select P0002 as your farm' }));
    expect(d.getByText('This parcel is your farm.')).toBeDefined();
  });

  it('shows details when a parcel on the map is clicked', async () => {
    const { container } = await renderLoaded();
    const shape = container.querySelector('[data-parcel="P0003"]');
    if (!shape) throw new Error('parcel shape missing');
    fireEvent.click(shape);
    expect(await screen.findByRole('heading', { name: 'Parcel P0003' })).toBeDefined();
    expect(container.querySelector('[data-details="P0003"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Zoom to P0003' })).toBeDefined();
  });

  it('moves focus to the details heading when a parcel on the map is clicked (issue #48)', async () => {
    const { container } = await renderLoaded();
    const shape = container.querySelector('[data-parcel="P0003"]');
    if (!shape) throw new Error('parcel shape missing');
    fireEvent.click(shape);
    const heading = await screen.findByRole('heading', { name: 'Parcel P0003' });
    await new Promise((r) => setTimeout(r, 0));
    expect(document.activeElement).toBe(heading);
  });

  it('gives each parcel its own focused heading while keeping the panel (issue #48)', async () => {
    const { container } = await renderLoaded();
    const clickParcel = (id: string) => {
      const shape = container.querySelector(`[data-parcel="${id}"]`);
      if (!shape) throw new Error(`parcel shape ${id} missing`);
      fireEvent.click(shape);
    };
    clickParcel('P0001');
    const firstHeading = await screen.findByRole('heading', { name: 'Parcel P0001' });
    const panel = firstHeading.closest('section');
    expect(document.activeElement).toBe(firstHeading);
    clickParcel('P0003');
    const heading = await screen.findByRole('heading', { name: 'Parcel P0003' });
    expect(heading).not.toBe(firstHeading);
    expect(firstHeading.isConnected).toBe(false);
    expect(panel).not.toBeNull();
    expect(heading.closest('section')).toBe(panel);
    expect(document.activeElement).toBe(heading);
  });

  it('zooms and resets the map view', async () => {
    const { container } = await renderLoaded();
    const svg = container.querySelector('svg.map-svg');
    const home = svg?.getAttribute('viewBox');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(svg?.getAttribute('viewBox')).not.toBe(home);
    fireEvent.click(screen.getByRole('button', { name: 'Whole county' }));
    expect(svg?.getAttribute('viewBox')).toBe(home);
  });
});

/**
 * Farm fixtures (Increment 4a, step 4); map units: 0 A, 1 B, 2 W (water), 3 C.
 * P0001 (22.24 ac): B 60%, A 40%, so 2 fields. P0002: water only.
 * P0003: A only. P0004 (32.12 ac): B 95%, C 5%, so C is too small for a field (D8).
 */
const FARM_SOILS: SoilSpec[][] = [
  [
    { mu: 1, pct: 60 },
    { mu: 0, pct: 40 },
  ],
  [{ mu: 2, pct: 100 }],
  [{ mu: 0, pct: 100 }],
  [
    { mu: 1, pct: 95 },
    { mu: 3, pct: 5 },
  ],
];
const loadFarmPack = () =>
  Promise.resolve(makePackJson(DEFAULT_PARCELS.map((p, i) => ({ ...p, soils: FARM_SOILS[i] ?? [{ mu: 0, pct: 100 }] }))));

async function renderFarm(loadData: () => Promise<unknown> = loadDataFixture) {
  const view = render(<MapScreen loadPack={loadFarmPack} loadData={loadData} />);
  await screen.findByText(/Showing 1-4 of 4 parcels/);
  return view;
}

/** Open a parcel's details and select it there; returns the details panel. */
async function selectInDetails(id: string): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: `Details for ${id}` }));
  const heading = await screen.findByRole('heading', { name: `Parcel ${id}` });
  const details = heading.closest('section');
  if (!(details instanceof HTMLElement)) throw new Error('details section missing');
  fireEvent.click(within(details).getByRole('button', { name: `Select ${id} as your farm` }));
  return details;
}

async function farmParcel(id: string): Promise<HTMLElement> {
  const details = await selectInDetails(id);
  fireEvent.click(await within(details).findByRole('button', { name: `Farm this parcel (${id})` }));
  return details;
}

describe('MapScreen, farming a parcel (Increment 4a)', () => {
  it('lists the soils of a parcel, largest first, once the soil data is loaded', async () => {
    await renderFarm();
    fireEvent.click(screen.getByRole('button', { name: 'Details for P0001' }));
    const heading = await screen.findByRole('heading', { name: 'Parcel P0001' });
    const details = heading.closest('section');
    if (!(details instanceof HTMLElement)) throw new Error('details section missing');
    expect(await within(details).findByRole('heading', { name: 'Soils' })).toBeDefined();
    const list = details.querySelector('.soil-shares');
    if (!(list instanceof HTMLElement)) throw new Error('soil list missing');
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '60% B B test unit',
      '40% A A test unit',
    ]);
  });

  it('sets up the farm, shows its 2 fields and moves focus to the summary', async () => {
    await renderFarm();
    const details = await farmParcel('P0001');
    expect(status().textContent).toBe(
      'Your farm is set up on P0001 with 2 fields. Next, choose whether you own or rent the land.',
    );
    const heading = await screen.findByRole('heading', { name: 'Your farm: parcel P0001' });
    await new Promise((r) => setTimeout(r, 0));
    expect(document.activeElement).toBe(heading);
    const table = screen.getByRole('table', { name: 'Fields on your farm' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => Array.from(r.children, (c) => c.textContent))).toEqual([
      ['Field 1', 'B B test unit', '13.34', 'Well drained', '120 mm (4.7 in)'],
      ['Field 2', 'A A test unit', '8.90', 'Well drained', '40 mm (1.6 in)'],
    ]);
    expect(within(details).getByText(/Your farm is set up on this parcel/)).toBeDefined();
  });

  it('removes Select and Deselect everywhere once the farm exists (D7)', async () => {
    await renderFarm();
    await farmParcel('P0001');
    await screen.findByRole('heading', { name: 'Your farm: parcel P0001' });
    expect(screen.queryAllByRole('button', { name: /^(Select|Deselect)/ })).toHaveLength(0);
    expect(screen.getAllByRole('button', { name: /^Details for/ })).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: 'Details for P0003' }));
    await screen.findByRole('heading', { name: 'Parcel P0003' });
    expect(screen.getByText('Your farm is on P0001, so you cannot choose another parcel now.')).toBeDefined();
  });

  it('records owned or rented land through the engine (F6)', async () => {
    await renderFarm();
    await farmParcel('P0001');
    expect(screen.getByText('Choose owned or rented to finish setting up your farm.')).toBeDefined();
    expect(screen.getByRole('group', { name: 'Do you own or rent this land?' })).toBeDefined();
    fireEvent.click(screen.getByRole('radio', { name: 'Rented' }));
    expect(status().textContent).toBe('You rent the land on P0001.');
    expect((screen.getByRole('radio', { name: 'Rented' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByText('Choose owned or rented to finish setting up your farm.')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Owned' }));
    expect(status().textContent).toBe('You own the land on P0001.');
    expect((screen.getByRole('radio', { name: 'Owned' }) as HTMLInputElement).checked).toBe(true);
  });

  it('explains why a parcel with no farmable soil cannot be farmed', async () => {
    await renderFarm();
    const details = await selectInDetails('P0002');
    expect(await within(details).findByText(/P0002 has no farmable soil/)).toBeDefined();
    expect(within(details).queryByRole('button', { name: /Farm this parcel/ })).toBeNull();
    expect(within(details).getByText('100% W W test unit (not farmable)')).toBeDefined();
  });

  it('puts both fields on the main soil when the second is too small, and lists it (D8)', async () => {
    await renderFarm();
    await farmParcel('P0004');
    const heading = await screen.findByRole('heading', { name: 'Your farm: parcel P0004' });
    const summary = heading.closest('section');
    if (!(summary instanceof HTMLElement)) throw new Error('farm summary missing');
    const s = within(summary);
    expect(s.getByText(/acres in 2 fields, both on the same soil\./)).toBeDefined();
    const rows = s.getAllByRole('row').slice(1);
    expect(rows.map((r) => r.children[1]?.textContent)).toEqual(['B B test unit', 'B B test unit']);
    expect(s.getByText('5% C C test unit')).toBeDefined();
  });

  it('says so when the soil data fails to load, and the map still works', async () => {
    await renderFarm(() => Promise.reject(new Error('network down')));
    const details = await selectInDetails('P0001');
    expect(await within(details).findByText(/Soil data could not be loaded.*network down/)).toBeDefined();
    expect(within(details).queryByRole('button', { name: /Farm this parcel/ })).toBeNull();
    expect(status().textContent).toBe('P0001 is now your farm.');
  });

  it('refuses a data pack that does not describe every soil on the map', async () => {
    const json = makeDataPackJson();
    json.soil_units = (json.soil_units as { mukey: string }[]).filter((u) => u.mukey !== '400');
    await renderFarm(() => Promise.resolve(json));
    const details = await selectInDetails('P0001');
    expect(await within(details).findByText(/map units missing from soil_units: C \(400\)/)).toBeDefined();
  });
});
