import { expect, test, type Page } from '@playwright/test';

const problems = new WeakMap<Page, string[]>();

/** Opens the playground, recording console errors and any request that leaves the site. */
async function open(page: Page, baseURL: string | undefined): Promise<void> {
  const seen: string[] = [];
  problems.set(page, seen);
  const origin = new URL(baseURL ?? 'http://localhost').origin;
  page.on('console', (message) => {
    if (message.type() === 'error') seen.push(message.text());
  });
  page.on('pageerror', (error) => seen.push(error.message));
  page.on('request', (request) => {
    if (new URL(request.url()).origin !== origin) seen.push(`off-site request: ${request.url()}`);
  });
  await page.goto('/playground/');
  await expect(page.locator('body[data-ready="true"]')).toBeAttached();
}

test.afterEach(({ page }) => {
  expect(problems.get(page) ?? []).toEqual([]);
});

const log = (page: Page) => page.locator('#log');
const card = (page: Page) => page.locator('#card');

test('the default example is signed on load, approves once and refuses a replay', async ({
  page,
  baseURL,
}) => {
  await open(page, baseURL);
  await expect(page.locator('#tool')).toHaveValue('refund_payment');
  await expect(card(page)).toContainText('refund_payment');
  await expect(card(page)).toContainText('"cus_1001"');
  await expect(page.locator('#token')).toHaveValue(/^ctsg1\./);
  await expect(page.locator('#token-meta')).toContainText('signature valid');

  await page.getByRole('button', { name: 'Approve and execute' }).click();
  await expect(log(page).locator('li').first()).toContainText('Approve: accepted');
  await expect(log(page).locator('li').first()).toContainText('Executed refund_payment');

  await page.getByRole('button', { name: 'Send the token again' }).click();
  await expect(log(page).locator('li.refused').first()).toHaveAttribute('data-code', 'spent');
  await expect(log(page).locator('li.refused').first()).toContainText('Each token works once');
});

test('an edited call is signed as typed, and tampering, forging and expiry are refused', async ({
  page,
  baseURL,
}) => {
  await open(page, baseURL);
  await page.locator('#tool').fill('close_account');
  await page.locator('#args').fill('{"accountId": "acc_777", "reason": "edited in the test"}');
  await page.getByRole('button', { name: 'Sign a preview' }).click();
  await expect(card(page)).toContainText('close_account');
  await expect(card(page)).toContainText('"acc_777"');

  await page.getByRole('button', { name: 'Change the arguments' }).click();
  await expect(log(page).locator('li').first()).toHaveAttribute('data-code', 'bad_signature');
  await expect(log(page).locator('li').first()).toContainText('acc_777-attacker');

  await page.getByRole('button', { name: 'Sign with another key' }).click();
  await expect(log(page).locator('li').first()).toHaveAttribute('data-code', 'bad_signature');

  await page.getByRole('button', { name: 'Approve and execute' }).click();
  await expect(log(page).locator('li').first()).toContainText('Executed close_account');
  await expect(log(page).locator('li').first()).toContainText('acc_777');

  await page.getByRole('button', { name: 'Jump past the expiry' }).click();
  await expect(log(page).locator('li').first()).toHaveAttribute('data-code', 'expired');
  await expect(card(page)).toContainText('expired');
});

test('a token bound to one approver is refused for another', async ({ page, baseURL }) => {
  await open(page, baseURL);
  await page.getByRole('button', { name: 'Delete a customer' }).click();
  await page.locator('#audience').fill('user:alice');
  await page.getByRole('button', { name: 'Sign a preview' }).click();
  await expect(card(page)).toContainText('user:alice');
  await page.locator('#approver').fill('user:bob');
  await page.getByRole('button', { name: 'Approve and execute' }).click();
  await expect(log(page).locator('li').first()).toHaveAttribute('data-code', 'wrong_audience');
  await page.locator('#approver').fill('user:alice');
  await page.getByRole('button', { name: 'Approve and execute' }).click();
  await expect(log(page).locator('li').first()).toContainText('Executed delete_customer');
});

test('bad input gets a readable error', async ({ page, baseURL }) => {
  await open(page, baseURL);
  await page.locator('#args').fill('{"customerId": ');
  await page.getByRole('button', { name: 'Sign a preview' }).click();
  await expect(page.getByRole('alert')).toContainText('Arguments are not valid JSON');

  await page.locator('#token').fill('not-a-token');
  await expect(card(page)).toContainText('malformed');
  await expect(card(page)).toContainText('not a Countersign token');
});

test('works from the keyboard', async ({ page, baseURL }) => {
  await open(page, baseURL);
  await page.getByRole('button', { name: 'Send a wire' }).focus();
  await page.keyboard.press('Enter');
  await expect(card(page)).toContainText('send_wire');
  await page.getByRole('button', { name: 'Approve and execute' }).focus();
  await page.keyboard.press('Enter');
  await expect(log(page).locator('li').first()).toContainText('Executed send_wire');
});

test('dark by default whatever the system prefers; the icon switch is remembered', async ({
  page,
  baseURL,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await open(page, baseURL);
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(await background()).toBe('rgb(10, 10, 10)');

  const button = page.getByRole('button', { name: 'Light theme' });
  await expect(button).toHaveText('');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await button.click();
  await expect.poll(background).toBe('rgb(255, 255, 255)');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.locator('body[data-ready="true"]')).toBeAttached();
  expect(await background()).toBe('rgb(255, 255, 255)');

  await page.getByRole('button', { name: 'Light theme' }).click();
  await expect.poll(background).toBe('rgb(10, 10, 10)');
});

test('the payload is a JSON tree and the log can be cleared with its icon', async ({ page, baseURL }) => {
  await open(page, baseURL);
  const payload = page.locator('#payload .tree');
  await expect(payload).toContainText('refund_payment');
  await expect(payload.locator('xpath=ancestor::figure').getByRole('button', { name: 'Copy' })).toBeVisible();
  await expect(page.locator('#log li')).not.toHaveCount(0);
  await page.getByRole('button', { name: 'Clear the log' }).click();
  await expect(page.locator('#log li')).toHaveCount(0);

  await page.locator('#token').fill('not-a-token');
  await expect(page.locator('#payload')).toContainText('token must look like ctsg1.');
});

test('the header links home, to GitHub and to all projects', async ({ page, baseURL }) => {
  await open(page, baseURL);
  const header = page.locator('header.top');
  await expect(header.getByRole('link', { name: 'Countersign' })).toHaveAttribute('href', '/');
  await expect(header.getByRole('link', { name: 'GitHub' })).toBeVisible();
  await expect(header.getByRole('link', { name: 'All projects' })).toBeVisible();
  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replaceAll('"', ''));
  });
  expect(fonts).toEqual(expect.arrayContaining(['Outfit', 'DM Sans', 'JetBrains Mono']));
});
