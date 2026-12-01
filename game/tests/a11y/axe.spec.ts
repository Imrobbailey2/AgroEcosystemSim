import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * The page type AxeBuilder expects. @axe-core/playwright types it with its own
 * copy of playwright-core; without a lockfile npm can install a second copy for
 * @playwright/test, giving two identical but incompatible Page types
 * (dequelabs/axe-core-npm#1279). The object at runtime is the same.
 */
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];

async function blockingViolations(page: Page) {
  const axePage = page as unknown as AxePage;
  const results = await new AxeBuilder({ page: axePage })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
}

test('map screen has no serious or critical axe violations', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText(/Showing 1-50 of/)).toBeVisible({ timeout: 30_000 });

  const blocking = await blockingViolations(page);
  expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
});

test('map screen with a parcel selected and shown has no serious or critical axe violations', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText(/Showing 1-50 of/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Details for P0001' }).click();
  await page.getByRole('button', { name: 'Select P0001 as your farm' }).click();
  await expect(page.getByText('This parcel is your farm.')).toBeVisible();

  const blocking = await blockingViolations(page);
  expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
});

test('first Tab press focuses the skip link and it moves focus to main', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: /skip to main content/i });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main#main')).toBeFocused();
});
