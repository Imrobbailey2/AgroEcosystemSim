/**
 * Increment 4a, step 4: from parcel to farm in the browser, with the real
 * Suwannee packs. Keyboard only, axe, and no requests outside the site.
 */
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/** See axe.spec.ts: the page type AxeBuilder expects. */
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];

async function blockingViolations(page: Page) {
  const results = await new AxeBuilder({ page: page as unknown as AxePage })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
}

/** Press Tab until the focused element's text matches, or fail. */
async function tabToText(page: Page, text: string, maxPresses = 60): Promise<void> {
  for (let i = 0; i < maxPresses; i += 1) {
    await page.keyboard.press('Tab');
    const current = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
    if (current === text) return;
  }
  throw new Error(`No focusable element with text "${text}" within ${maxPresses} Tab presses`);
}

/** Press Tab until the focused element matches the CSS selector, or fail. */
async function tabTo(page: Page, selector: string, maxPresses = 60): Promise<void> {
  for (let i = 0; i < maxPresses; i += 1) {
    await page.keyboard.press('Tab');
    const found = await page.evaluate((sel) => document.activeElement?.matches(sel) ?? false, selector);
    if (found) return;
  }
  throw new Error(`No focusable element matching ${selector} within ${maxPresses} Tab presses`);
}

async function openMap(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByText(/Showing 1-50 of/)).toBeVisible({ timeout: 30_000 });
}

test('a parcel can be farmed and its tenure chosen with the keyboard alone (F4, F6)', async ({ page }) => {
  await openMap(page);
  await tabTo(page, '#filter-id');
  await page.keyboard.type('P0001');
  await expect(page.getByText('Showing 1-1 of 1 parcels.')).toBeVisible();

  await tabToText(page, 'Details for P0001');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Parcel P0001' })).toBeFocused();
  await expect(page.locator('.parcel-details').getByRole('heading', { name: 'Soils' })).toBeVisible();

  await tabToText(page, 'Select P0001 as your farm');
  await page.keyboard.press('Enter');
  await expect(page.locator('.announcement')).toHaveText('P0001 is now your farm.');

  await tabToText(page, 'Farm this parcel (P0001)');
  await page.keyboard.press('Enter');
  const heading = page.getByRole('heading', { name: 'Your farm: parcel P0001' });
  await expect(heading).toBeFocused();
  await expect(page.locator('.announcement')).toHaveText(
    'Your farm is set up on P0001 with 2 fields. Next, choose whether you own or rent the land.',
  );

  // Spot-check row 1: fields on map units 43 and 14 (design note, step 4a.3).
  const soils = page.getByRole('table', { name: 'Fields on your farm' }).locator('tbody tr td:nth-of-type(1)');
  await expect(soils).toHaveCount(2);
  await expect(soils.nth(0)).toHaveText(/^43 /);
  await expect(soils.nth(1)).toHaveText(/^14 /);

  await tabTo(page, 'input[name="tenure"]');
  await page.keyboard.press('Space');
  await expect(page.locator('.announcement')).toHaveText(/^You (own|rent) the land on P0001\.$/);
  await expect(page.getByRole('button', { name: /^(Select|Deselect)/ })).toHaveCount(0);
});

test('the farm summary has no serious or critical axe violations', async ({ page }) => {
  await openMap(page);
  await page.getByRole('button', { name: 'Details for P0001' }).click();
  await page.getByRole('button', { name: 'Select P0001 as your farm' }).click();
  await page.getByRole('button', { name: 'Farm this parcel (P0001)' }).click();
  await expect(page.getByRole('heading', { name: 'Your farm: parcel P0001' })).toBeVisible();
  await page.getByRole('radio', { name: 'Rented' }).check();

  const blocking = await blockingViolations(page);
  expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
});

test('a parcel with no farmable soil explains why it cannot be farmed (D4)', async ({ page }) => {
  await openMap(page);
  await page.getByLabel('Parcel ID contains').fill('P0822');
  await page.getByRole('button', { name: 'Details for P0822' }).click();
  await page.getByRole('button', { name: 'Select P0822 as your farm' }).click();
  await expect(page.getByText(/P0822 has no farmable soil/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Farm this parcel/ })).toHaveCount(0);
});

test('soil data loads from the site itself, with no requests outside it (NF1)', async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? 'http://localhost').origin;
  const outside: string[] = [];
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(origin) || url.startsWith('data:')) return route.continue();
    outside.push(url);
    return route.abort();
  });
  await openMap(page);
  await page.getByRole('button', { name: 'Details for P0001' }).click();
  await expect(page.locator('.parcel-details').getByRole('heading', { name: 'Soils' })).toBeVisible();
  expect(outside).toEqual([]);
});
