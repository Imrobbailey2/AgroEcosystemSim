import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/preact';
import { App } from '../../src/App';
import { makePackJson } from './engine/fixtures';

afterEach(cleanup);

const loadFixture = () => Promise.resolve(makePackJson());

describe('App shell', () => {
  it('renders a single level-1 heading', () => {
    render(<App loadPack={loadFixture} />);
    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent).toContain('Farm Simulator');
  });

  it('provides a skip link to the main landmark', () => {
    render(<App loadPack={loadFixture} />);
    const skip = screen.getByRole('link', { name: /skip to main content/i });
    expect(skip.getAttribute('href')).toBe('#main');
    expect(screen.getByRole('main').id).toBe('main');
  });

  it('opens on the map screen', async () => {
    render(<App loadPack={loadFixture} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Choose your farm parcel' })).toBeDefined();
    expect(await screen.findByText(/Showing 1-4 of 4 parcels/)).toBeDefined();
  });
});
