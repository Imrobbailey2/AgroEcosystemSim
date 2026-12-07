/**
 * Increment 3 spot-check, browser half of rows 4, 7 and 10
 * (docs/increment-3-spot-check.md). The map-pack half of rows 4 and 7 is
 * scripts/spot_check_inc3.py.
 */
import { expect, test, type Page } from '@playwright/test';

// Same patterns as the pipeline privacy scan and scripts/spot_check_inc3.py.
const PARCEL_ID_LIKE = /\d{2}-\d{2}-\d{2}-\d{3,}|(?<![A-Za-z0-9])\d{9,}(?![A-Za-z0-9])/;
const STREET_ADDRESS =
  /\b\d{1,6}\s+(?:[NSEW]{1,2}\s+)?(?:[A-Z0-9]+\s+){0,4}(?:RD|ROAD|ST|STREET|AVE|AVENUE|LN|LANE|DR|DRIVE|HWY|HIGHWAY|TER|TERRACE|TRL|TRAIL|PL|PLACE|CT|COURT|WAY|BLVD|LOOP|PATH|CIR|CIRCLE|CR|SR)\b/;
const OWNER_OR_SALE_WORDS = /owner|sale|sold|mailing|address|legal description/i;
const DETAIL_LABELS = ['Size', 'Land use', 'Zoning', 'Can it be farmed?'];
const MIN_ACRES = 10;

async function openMap(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByText(/Showing 1-50 of/)).toBeVisible({ timeout: 30_000 });
}

/** Number of parcels in the list status line, e.g. "Showing 1-50 of 5,978 parcels." */
async function listTotal(page: Page): Promise<number> {
  const status = (await page.locator('.list-status').textContent()) ?? '';
  const match = /of ([\d,]+) parcels/.exec(status);
  if (!match?.[1]) throw new Error(`Unexpected list status: ${status}`);
  return Number(match[1].replace(/,/g, ''));
}

/** Opens details for the first parcel in the list as currently sorted and returns its ID. */
async function openFirstDetails(page: Page): Promise<string> {
  const button = page.locator('.parcel-results li').first().getByRole('button', { name: /^Details for P\d+$/ });
  const name = ((await button.textContent()) ?? '').replace(/^Details\s*for\s*/, '').trim();
  await button.click();
  await expect(page.getByRole('heading', { name: `Parcel ${name}` })).toBeVisible();
  return name;
}

async function expectPrivateDetails(page: Page, id: string): Promise<void> {
  const details = page.locator('.parcel-details');
  await expect(details.getByRole('heading', { name: `Parcel ${id}` })).toBeVisible();
  expect(await details.locator('dt').allTextContents()).toEqual(DETAIL_LABELS);
  const text = (await details.textContent()) ?? '';
  expect(text, `details for ${id}`).not.toMatch(PARCEL_ID_LIKE);
  expect(text, `details for ${id}`).not.toMatch(STREET_ADDRESS);
  expect(text, `details for ${id}`).not.toMatch(OWNER_OR_SALE_WORDS);
  expect(text).toContain(id);
}

test('row 4: parcel details show only the P-number, size, land use, zoning and eligibility', async ({ page }) => {
  await openMap(page);
  // Row 1 parcel, a parcel from the middle of the ID list, and the largest parcel (rows 1-3).
  await page.getByRole('button', { name: 'Details for P0001' }).click();
  await expectPrivateDetails(page, 'P0001');

  const total = await listTotal(page);
  const middle = `P${String(Math.ceil(total / 2)).padStart(4, '0')}`;
  await page.getByLabel('Parcel ID contains').fill(middle);
  await page.getByRole('button', { name: `Details for ${middle}` }).click();
  await expectPrivateDetails(page, middle);

  await page.getByLabel('Parcel ID contains').fill('');
  await page.getByLabel('Sort by').selectOption('acres-desc');
  const largest = await openFirstDetails(page);
  await expectPrivateDetails(page, largest);
});

test('row 7: the smallest parcel is at least 10 acres and the map draws only the listed parcels', async ({ page }) => {
  await openMap(page);
  const total = await listTotal(page);
  expect(total).toBeGreaterThan(0);
  await expect(page.locator('[data-parcel]')).toHaveCount(total);

  await page.getByLabel('Sort by').selectOption('acres-asc');
  const summary = (await page.locator('.parcel-results li .parcel-summary').first().textContent()) ?? '';
  const match = /,\s*([\d,.]+) acres/.exec(summary);
  if (!match?.[1]) throw new Error(`Unexpected parcel summary: ${summary}`);
  expect(Number(match[1].replace(/,/g, '')), summary).toBeGreaterThanOrEqual(MIN_ACRES);
  const smallest = await openFirstDetails(page);
  await expect(page.locator('.parcel-details dd').first()).toHaveText(/acres$/);
  expect(smallest).toMatch(/^P\d{4,}$/);
});

test('row 10: once loaded, the map, list and details work with the network off (NF1)', async ({
  page,
  context,
  baseURL,
}) => {
  const origin = new URL(baseURL ?? 'http://localhost').origin;
  const outside: string[] = [];
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(origin) || url.startsWith('data:')) return route.continue();
    outside.push(url);
    return route.abort();
  });
  await openMap(page);

  const offlineRequests: string[] = [];
  page.on('request', (request) => offlineRequests.push(request.url()));
  await context.setOffline(true);
  try {
    await expect(page.getByText(/not real listings/i)).toBeVisible();

    await page.getByLabel('Parcel ID contains').fill('P0042');
    await expect(page.getByText('Showing 1-1 of 1 parcels.')).toBeVisible();
    await page.getByRole('button', { name: 'Details for P0042' }).click();
    await expect(page.getByRole('heading', { name: 'Parcel P0042' })).toBeVisible();

    const svg = page.locator('svg.map-svg');
    const homeView = (await svg.getAttribute('data-view')) ?? '';
    await page.getByRole('button', { name: 'Zoom to P0042' }).click();
    await expect(svg).not.toHaveAttribute('data-view', homeView);
    await page.getByRole('button', { name: 'Zoom out' }).click();
    await page.getByRole('button', { name: 'Whole county' }).click();
    await expect(svg).toHaveAttribute('data-view', homeView);

    await page.getByRole('button', { name: 'Select P0042 as your farm' }).click();
    await expect(page.locator('.announcement')).toHaveText('P0042 is now your farm.');
    await expect(page.locator('[data-selected="P0042"]')).toHaveCount(1);

    await page.getByLabel('Parcel ID contains').fill('');
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByText(/Showing 51-100 of/)).toBeVisible();
  } finally {
    await context.setOffline(false);
  }

  expect(offlineRequests, 'requests made while offline').toEqual([]);
  expect(outside, 'requests outside the site').toEqual([]);
});
