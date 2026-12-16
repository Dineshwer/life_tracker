import { test, expect } from '@playwright/test';

/* Soft sounds: a switch in Settings, off by default; turning it on is remembered (synced kv 'ledger-sounds'). */
const STORE = 'life-tracker-v1';

test('Settings has a Sounds switch, off by default, that toggles and is remembered', async ({ page }) => {
  await page.goto('/settings?demo=1');
  const sw = page.getByTestId('sounds-switch');
  await sw.scrollIntoViewIfNeeded();
  await expect(sw).toBeVisible();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}')?.state?.kv?.find((x: { id: string }) => x.id === 'ledger-sounds')?.value, STORE)).toBe('on');
  await page.reload();
  await expect(page.getByTestId('sounds-switch')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('sounds-switch').click();
  await expect(page.getByTestId('sounds-switch')).toHaveAttribute('aria-checked', 'false');
});
