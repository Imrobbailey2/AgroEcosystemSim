/**
 * Increment 4a spot-check, browser half of rows 4, 7, 10 and 11
 * (docs/increment-4a-spot-check.md). The data half of row 4 is
 * tests/unit/engine/real-packs.test.ts; the keyboard, axe and no-farmable-soil
 * checks (rows 6 and 8) are tests/a11y/farm.spec.ts.
 */
import { expect, test, type Page } from '@playwright/test';

// Same patterns as tests/a11y/spotcheck.spec.ts and scripts/spot_check_inc3.py.
const PARCEL_ID_LIKE = /\d{2}-\d{2}-\d{2}-\d{3,}|(?<![A-Za-z0-9])\d{9,}(?![A-Za-z0-9])/;
const STREET_ADDRESS =
  /\b\d{1,6}\s+(?:[NSEW]{1,2}\s+)?(?:[A-Z0-9]+\s+){0,4}(?:RD|ROAD|ST|STREET|AVE|AVENUE|LN|LANE|DR|DRIVE|HWY|HIGHWAY|TER|TERRACE|TRL|TRAIL|PL|PLACE|CT|COURT|WAY|BLVD|LOOP|PATH|CIR|CIRCLE|CR|SR)\b/;
const OWNER_OR_SALE_WORDS = /owner|sale|sold|mailing|address|legal description/i;

async function openMap(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByText(/Showing 1-50 of/)).toBeVisible({ timeout: 30_000 });
}

/** Finds a parcel by ID, selects it and farms it. */
async function farmParcel(page: Page, id: string): Promise<void> {
  await page.getByLabel('Parcel ID contains').fill(id);
  await page.getByRole('button', { name: `Details for ${id}` }).click();
  await expect(page.locator('.parcel-details').getByRole('heading', { name: 'Soils' })).toBeVisible();
  await page.getByRole('button', { name: `Select ${id} as your farm` }).click();
  await page.getByRole('button', { name: `Farm this parcel (${id})` }).click();
  await expect(page.getByRole('heading', { name: `Your farm: parcel ${id}` })).toBeFocused();
}

/** Soil symbol (first word of the soil column) and acres of each field. */
async function fieldValues(page: Page): Promise<{ musym: string; acres: number }[]> {
  const rows = page.getByRole('table', { name: 'Fields on your farm' }).locator('tbody tr');
  await expect(rows).toHaveCount(2);
  const out: { musym: string; acres: number }[] = [];
  for (const row of await rows.all()) {
    const soil = (await row.locator('td').nth(0).textContent()) ?? '';
    const acres = (await row.locator('td').nth(1).textContent()) ?? '';
    out.push({ musym: soil.trim().split(/\s+/)[0] ?? '', acres: Number(acres.replace(/,/g, '')) });
  }
  return out;
}

function expectPrivate(text: string, where: string): void {
  expect(text, where).not.toMatch(PARCEL_ID_LIKE);
  expect(text, where).not.toMatch(STREET_ADDRESS);
  expect(text, where).not.toMatch(OWNER_OR_SALE_WORDS);
}

test('row 4, P0001: fields on 43 and 14, about 21.55 and 8.93 acres', async ({ page }) => {
  await openMap(page);
  await farmParcel(page, 'P0001');
  const fields = await fieldValues(page);
  expect(fields.map((f) => f.musym)).toEqual(['43', '14']);
  expect(fields[0]?.acres).toBeCloseTo(21.55, 1);
  expect(fields[1]?.acres).toBeCloseTo(8.93, 1);
});

test('row 4, P2988: both fields on 7, half the parcel each; water and soil 2 listed without a field (D4, D8)', async ({
  page,
}) => {
  await openMap(page);
  await farmParcel(page, 'P2988');
  const fields = await fieldValues(page);
  expect(fields.map((f) => f.musym)).toEqual(['7', '7']);
  expect(fields[0]?.acres).toBe(fields[1]?.acres);
  const summary = page.locator('.farm-summary');
  await expect(summary).toContainText('both on the same soil');
  const others = summary.locator('.soil-shares li');
  await expect(others.filter({ hasText: /% 99 .*\(not farmable\)$/ })).toHaveCount(1);
  await expect(others.filter({ hasText: /% 2 / })).toHaveCount(1);
});

test('row 4, P2891: fields on 35 and 46', async ({ page }) => {
  await openMap(page);
  await farmParcel(page, 'P2891');
  const fields = await fieldValues(page);
  expect(fields.map((f) => f.musym)).toEqual(['35', '46']);
});

test('row 7: soils and the farm summary show only the P-number and soil data', async ({ page }) => {
  await openMap(page);
  await farmParcel(page, 'P0001');
  await page.getByRole('radio', { name: 'Owned' }).check();

  const details = (await page.locator('.parcel-details').textContent()) ?? '';
  expectPrivate(details, 'details for P0001');
  expect(details).toContain('P0001');

  // The tenure hints are fixed game text ("landowner"), so only the fields
  // and soil lists are scanned in the summary.
  const summary = page.locator('.farm-summary');
  const table = (await summary.getByRole('table', { name: 'Fields on your farm' }).textContent()) ?? '';
  const soils = (await summary.locator('.soil-shares').allTextContents()).join(' ');
  expectPrivate(`${table} ${soils}`, 'farm summary for P0001');
  await expect(summary.getByRole('heading')).toHaveText('Your farm: parcel P0001');
});

test('row 10: once loaded, a farm can be set up with the network off (NF1)', async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL ?? 'http://localhost').origin;
  const outside: string[] = [];
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(origin) || url.startsWith('data:')) return route.continue();
    outside.push(url);
    return route.abort();
  });
  await openMap(page);
  // The soils list appears once the data pack has loaded.
  await page.getByRole('button', { name: 'Details for P0001' }).click();
  await expect(page.locator('.parcel-details').getByRole('heading', { name: 'Soils' })).toBeVisible();

  const offlineRequests: string[] = [];
  page.on('request', (request) => offlineRequests.push(request.url()));
  await context.setOffline(true);
  try {
    await page.getByRole('button', { name: 'Select P0001 as your farm' }).click();
    await page.getByRole('button', { name: 'Farm this parcel (P0001)' }).click();
    await expect(page.getByRole('heading', { name: 'Your farm: parcel P0001' })).toBeFocused();
    await page.getByRole('radio', { name: 'Rented' }).check();
    await expect(page.locator('.announcement')).toHaveText('You rent the land on P0001.');
  } finally {
    await context.setOffline(false);
  }

  expect(offlineRequests, 'requests made while offline').toEqual([]);
  expect(outside, 'requests outside the site').toEqual([]);
});

test('row 11: once the farm is set up, the parcel cannot change but Details still works (D7)', async ({ page }) => {
  await openMap(page);
  await farmParcel(page, 'P0001');

  await page.getByLabel('Parcel ID contains').fill('');
  await expect(page.locator('.parcel-results').getByRole('button', { name: /^(Select|Deselect) / })).toHaveCount(0);

  // Another parcel: the second one in the list.
  const other = page.locator('.parcel-results li').nth(1).getByRole('button', { name: /^Details for P\d+$/ });
  const otherId = ((await other.textContent()) ?? '').replace(/^Details\s*for\s*/, '').trim();
  expect(otherId).toMatch(/^P\d{4,}$/);
  expect(otherId).not.toBe('P0001');
  await other.click();
  const details = page.locator('.parcel-details');
  await expect(details.getByRole('heading', { name: `Parcel ${otherId}` })).toBeVisible();
  await expect(details).toContainText('Your farm is on P0001, so you cannot choose another parcel now.');
  await expect(details.getByRole('button', { name: /^(Select|Deselect|Farm this parcel)/ })).toHaveCount(0);
});
