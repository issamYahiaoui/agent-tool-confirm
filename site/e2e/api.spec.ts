import { expect, test } from '@playwright/test';

// The API reference, built from the source: one page per module, in both languages.

test('the index links one page per module and each opens', async ({ page }) => {
  await page.goto('/api/');
  await expect(page.getByRole('heading', { level: 1, name: 'API reference' })).toBeVisible();
  await expect(page.locator('nav [aria-current="page"]')).toHaveText('API');
  const links = page.locator('main table a');
  await expect(links).toHaveCount(12);

  await links.filter({ hasText: /^agent-tool-confirm\/redis$/ }).click();
  await expect(page).toHaveURL(/\/api\/typescript\/redis\/$/);
  await expect(
    page.getByRole('heading', { level: 3, name: 'RedisSpentTokenStore', exact: true }),
  ).toBeVisible();
});

test('the TypeScript reference shows signatures in code blocks and its links land', async ({ page }) => {
  await page.goto('/api/typescript/agent-tool-confirm/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('agent-tool-confirm');
  await expect(page.getByRole('heading', { level: 3, name: 'Countersign', exact: true })).toBeVisible();
  await expect(page.locator('figure.block pre').first()).toBeVisible();
  const missing = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLAnchorElement>('main a[href^="#"]')]
      .map((a) => decodeURIComponent(a.hash.slice(1)))
      .filter((id) => !document.getElementById(id)),
  );
  expect(missing).toEqual([]);
});

test('the Python reference lists the exports with their signatures', async ({ page }) => {
  await page.goto('/api/python/agent_tool_confirm/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('agent_tool_confirm');
  await expect(page.getByRole('heading', { level: 3, name: 'SyncCountersign', exact: true })).toBeVisible();
  await expect(page.locator('main')).toContainText('class Countersign(CountersignCore)');
  // Long generated names wrap instead of pushing the page sideways on a phone.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
