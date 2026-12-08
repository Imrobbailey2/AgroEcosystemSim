import { expect, test, type Page } from '@playwright/test';

/** Press Tab until the focused element matches the CSS selector, or fail. */
async function tabTo(page: Page, selector: string, maxPresses = 40): Promise<void> {
  for (let i = 0; i < maxPresses; i += 1) {
    await page.keyboard.press('Tab');
    const found = await page.evaluate((sel) => document.activeElement?.matches(sel) ?? false, selector);
    if (found) return;
  }
  throw new Error(`No focusable element matching ${selector} within ${maxPresses} Tab presses`);
}

/** Press Tab until the focused element's text matches, or fail. */
async function tabToText(page: Page, text: string, maxPresses = 40): Promise<void> {
  for (let i = 0; i < maxPresses; i += 1) {
    await page.keyboard.press('Tab');
    const current = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
    if (current === text) return;
  }
  throw new Error(`No focusable element with text "${text}" within ${maxPresses} Tab presses`);
}

test('a parcel can be found, inspected and selected with the keyboard alone (F6)', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText(/Showing 1-50 of/)).toBeVisible({ timeout: 30_000 });

  await tabTo(page, '#filter-id');
  await page.keyboard.type('P0042');
  await expect(page.getByText('Showing 1-1 of 1 parcels.')).toBeVisible();

  await tabToText(page, 'Details for P0042');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Parcel P0042' })).toBeFocused();

  await tabToText(page, 'Select P0042 as your farm');
  await page.keyboard.press('Enter');
  await expect(page.locator('.announcement')).toHaveText('P0042 is now your farm.');
  await expect(page.locator('[data-selected="P0042"]')).toHaveCount(1);
  await expect(page.getByText('This parcel is your farm.')).toBeVisible();
});

test('clicking a parcel on the map shows its details (F5)', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText(/Showing 1-50 of/)).toBeVisible({ timeout: 30_000 });
  await page.locator('[data-parcel="P0002"]').dispatchEvent('click');
  await expect(page.getByRole('heading', { name: 'Parcel P0002' })).toBeVisible();
  await expect(page.locator('[data-details="P0002"]')).toHaveCount(1);
});

test('showing another parcel from the map focuses the same heading and announces it (issue #48)', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByText(/Showing 1-50 of/)).toBeVisible({ timeout: 30_000 });
  await page.locator('[data-parcel="P0001"]').dispatchEvent('click');
  await expect(page.getByRole('heading', { name: 'Parcel P0001' })).toBeFocused();
  await expect(page.locator('.announcement')).toHaveText('Showing details for P0001.');

  // Mark the heading element; the mark survives only if the element is kept.
  await page.locator('#details-heading').evaluate((el) => el.setAttribute('data-test-kept', 'yes'));
  await page.locator('[data-parcel="P0002"]').dispatchEvent('click');
  await expect(page.getByRole('heading', { name: 'Parcel P0002' })).toBeFocused();
  await expect(page.locator('#details-heading')).toHaveAttribute('data-test-kept', 'yes');
  await expect(page.locator('.announcement')).toHaveText('Showing details for P0002.');
});

test('the game makes no requests outside the site (NF1)', async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? 'http://localhost').origin;
  const outside: string[] = [];
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(origin) || url.startsWith('data:')) return route.continue();
    outside.push(url);
    return route.abort();
  });
  await page.goto('/');
  await expect(page.getByText(/Showing 1-50 of/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/not real listings/i)).toBeVisible();
  expect(outside).toEqual([]);
});
