import { test, expect, type Page } from '@playwright/test';
import { MODES, SKINS, contrastIssues, expectCleanLayout, layout, visit } from './fixtures';

/* The mood check-in popup. Browser tests are automation (navigator.webdriver), so it only opens with ?checkin=1, the link a reminder opens. */
const STORE = 'life-tracker-v1';
const state = (page: Page) => page.evaluate((k) => { window.dispatchEvent(new Event('pagehide')); return JSON.parse(localStorage.getItem(k) || '{}').state; }, STORE);
const open = async (page: Page, q = '?checkin=1', at = '2026-03-10T14:20:00') => { await page.clock.setFixedTime(new Date(at)); await page.goto(`/today${q}`); };

test('opens for the current slot, picking a level logs it, closes and clears ?checkin', async ({ page }) => {
  await open(page);
  const d = page.getByRole('dialog', { name: 'How are you this afternoon?' });
  await expect(d).toBeVisible();
  await d.getByRole('button', { name: 'Good' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.toast')).toContainText('Logged: Good this afternoon');
  expect((await state(page)).moods).toMatchObject([{ id: 'mood:2026-03-10:afternoon', slot: 'afternoon', mood: 4 }]);
  await expect(page).not.toHaveURL(/checkin/);
});

test('opens by itself only when the slot is not logged; ?checkin=1 opens it to change it', async ({ page }) => {
  await open(page, '');
  await page.waitForTimeout(2000);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByTestId('mood-checkin').getByRole('button', { name: 'Okay' }).click();
  await open(page, '?demo=1');
  await page.waitForTimeout(2000);
  await expect(page.getByTestId('mood-prompt')).toHaveCount(0);
  // a long-press or a reminder (?checkin=1) opens it anyway, to change it
  await open(page);
  await expect(page.getByTestId('mood-prompt')).toBeVisible();
});

test('"Not now" closes it and remembers the slot on this device', async ({ page }) => {
  await open(page, '?checkin=1', '2026-03-10T21:30:00');
  const d = page.getByRole('dialog', { name: 'How are you tonight?' });
  await d.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('ledger-mood-skip'))).toBe('2026-03-10:night');
  expect((await state(page)).moods ?? []).toEqual([]);
});

for (const skin of SKINS) for (const mode of MODES) {
  test(`popup matrix · ${skin} · ${mode}`, async ({ page }, info) => {
    await page.clock.setFixedTime(new Date('2026-03-10T09:10:00'));
    await visit(page, '/today', skin, mode, 'checkin=1');
    await expect(page.getByTestId('mood-prompt')).toBeVisible();
    await page.waitForTimeout(400);
    expectCleanLayout({ ...(await layout(page, { touch: info.project.name !== 'desktop' })), tabbarGap: null }, `mood popup ${skin} ${mode}`);
    expect(await contrastIssues(page, '.sheet'), 'popup contrast').toEqual([]);
  });
}
