import { expect, test } from '@playwright/test';

/** The site and the studio in English, and the language switch between both versions. */
test('English pages are in English and link to the Spanish ones', async ({ page }) => {
  await page.goto('/en/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Record your screen');
  await expect(page.locator('link[rel="alternate"][hreflang="es"]')).toHaveAttribute('href', /\/$/);
  await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute('href', /\/en\/$/);

  await page.goto('/en/help/');
  await expect(page.getByRole('heading', { level: 1 })).not.toContainText('Guía');
  await page.getByRole('link', { name: 'Español' }).click();
  await expect(page).toHaveURL(/\/ayuda\/$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
});

test('the studio opens in English and the editor uses English labels', async ({ page }) => {
  await page.goto('/en/studio/');
  await expect(page.getByRole('button', { name: 'Choose screen' })).toBeVisible();
  await page.getByRole('button', { name: 'Editor', exact: true }).click();
  await expect(page.getByRole('tab', { name: /^Main/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'AI', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeVisible();
});
