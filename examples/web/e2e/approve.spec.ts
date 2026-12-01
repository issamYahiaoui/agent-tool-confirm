import { expect, test, type Page } from '@playwright/test';

async function resetDemo(page: Page): Promise<void> {
  await expect(page.locator('[data-ready="true"]')).toBeVisible();
  await page.getByRole('button', { name: 'Reset demo' }).click();
  await expect(page.getByText('No pending tool call')).toBeVisible();
  await expect(page.getByTestId('ask-agent')).toBeEnabled();
}

for (const backend of ['nestjs', 'fastapi'] as const) {
  test(`approve executes once, replay is refused (${backend})`, async ({ page }) => {
    await page.goto(`/?backend=${backend}`);
    await resetDemo(page);
    await page.getByTestId('ask-agent').click();
    await expect(page.getByTestId('tool-name')).toHaveText('refund_payment');
    await expect(page.getByTestId('tool-arguments')).toContainText('cus_1001');

    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByTestId('decision')).toHaveText('approved and executed');
    await expect(page.getByTestId('log')).toContainText('refunded 49.99 EUR to Ada Byron');

    await page.getByTestId('replay').click();
    await expect(page.getByTestId('log')).toContainText('409 spent');
  });
}

test('reject spends the token', async ({ page }) => {
  await page.goto('/?backend=nestjs');
  await resetDemo(page);
  await page.getByTestId('ask-agent').click();
  await page.getByRole('button', { name: 'Reject' }).click();
  await expect(page.getByTestId('decision')).toHaveText('rejected');
  await page.getByTestId('replay').click();
  await expect(page.getByTestId('log')).toContainText('409 spent');
  await expect(page.getByTestId('customers')).not.toContainText('−');
});
