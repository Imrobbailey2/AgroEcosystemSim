import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/preact';
import { MapScreen } from '../../../src/ui/map/MapScreen';
import { makePackJson } from '../engine/fixtures';

afterEach(cleanup);

const loadFixture = () => Promise.resolve(makePackJson());

async function renderLoaded() {
  const view = render(<MapScreen loadPack={loadFixture} />);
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
    const { container } = render(<MapScreen loadPack={loadFixture} />);
    expect(screen.getByRole('status').textContent).toMatch(/Loading the county map/);
    await screen.findByText(/Showing 1-4 of 4 parcels/);
    expect(screen.getByText('Real shapes, not real listings.')).toBeDefined();
    expect(container.querySelectorAll('[data-parcel]')).toHaveLength(4);
    expect(screen.getByRole('img', { name: /farm parcels/ })).toBeDefined();
  });

  it('reports a map pack that fails to load', async () => {
    render(<MapScreen loadPack={() => Promise.resolve({ format: 'something-else' })} />);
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
    expect(status().textContent).toBe('Showing details for P0002.');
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

  it('keeps the details heading and announces each parcel shown from the map (issue #48)', async () => {
    const { container } = await renderLoaded();
    const clickParcel = (id: string) => {
      const shape = container.querySelector(`[data-parcel="${id}"]`);
      if (!shape) throw new Error(`parcel shape ${id} missing`);
      fireEvent.click(shape);
    };
    clickParcel('P0001');
    const firstHeading = await screen.findByRole('heading', { name: 'Parcel P0001' });
    await new Promise((r) => setTimeout(r, 0));
    expect(document.activeElement).toBe(firstHeading);
    expect(status().textContent).toBe('Showing details for P0001.');

    clickParcel('P0003');
    const heading = await screen.findByRole('heading', { name: 'Parcel P0003' });
    await new Promise((r) => setTimeout(r, 0));
    // Same element: removing it sent VoiceOver back to the map legend.
    expect(heading).toBe(firstHeading);
    expect(heading.isConnected).toBe(true);
    expect(document.activeElement).toBe(heading);
    expect(status().textContent).toBe('Showing details for P0003.');
  });

  it('a selection announcement replaces the details announcement', async () => {
    const { container } = await renderLoaded();
    const shape = container.querySelector('[data-parcel="P0001"]');
    if (!shape) throw new Error('parcel shape missing');
    fireEvent.click(shape);
    const heading = await screen.findByRole('heading', { name: 'Parcel P0001' });
    const details = heading.closest('section');
    if (!details) throw new Error('details section missing');
    fireEvent.click(within(details).getByRole('button', { name: 'Select P0001 as your farm' }));
    expect(status().textContent).toBe('P0001 is now your farm.');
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
