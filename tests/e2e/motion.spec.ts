import { test, expect, type CDPSession, type Page } from '@playwright/test';
import { settled } from './fixtures';

/* Motion, with animations ON (every other spec runs with reduce motion so it can measure pages at rest).
   Page changes keep the old page on screen while it moves out and never show the new page at the old scroll position; the swipe
   shows a preview of the next section that follows the finger; sheets slide up and close when dragged down; vibration is only
   for key moments and has an off switch. */
test.use({ contextOptions: { reducedMotion: 'no-preference' } });
test.skip(({ isMobile }) => !isMobile, 'phone motion');

const open = async (page: Page, path: string) => {
  await page.clock.setFixedTime(new Date('2026-03-10T10:00:00'));
  await page.addInitScript(() => {
    (window as unknown as { __buzz: unknown[] }).__buzz = [];
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: (p: unknown) => { (window as unknown as { __buzz: unknown[] }).__buzz.push(p); return true; } });
  });
  await page.goto(`${path}?demo=1&skin=rings&mode=dark`);
  await expect(page.locator('.route').first()).toBeVisible();
  await page.waitForTimeout(600);
};
const buzz = (page: Page) => page.evaluate(() => (window as unknown as { __buzz: unknown[] }).__buzz.length);
const touch = async (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x!, y: y! }] });

test('bar tap: the old page stays and moves out, the new page starts at the top, then the old layer is gone', async ({ page }) => {
  await open(page, '/today');
  await page.evaluate(() => window.scrollTo(0, 500));
  await page.waitForTimeout(250);
  await page.evaluate(() => window.scrollBy(0, -60)); // scrolling up brings the bar back
  await expect(page.locator('.tabbar')).not.toHaveClass(/hide/);
  await page.waitForTimeout(400);
  await page.locator('.tabbar a[href="/gym"]').click();
  const r = await page.evaluate(() => ({ exits: document.querySelectorAll('.route-exit').length, y: Math.round(scrollY) }));
  expect(r.exits, 'old page kept while it moves out').toBe(1);
  expect(r.y, 'new page starts at the top').toBe(0);
  await expect(page.locator('.route[data-enter="next"]')).toHaveCount(1);
  await expect(page.locator('.route-exit')).toHaveCount(0, { timeout: 2000 });
  // no vibration for navigation
  expect(await buzz(page)).toBe(0);
});

test('swipe: a preview of the next section follows the finger, then it lands there', async ({ page }) => {
  await open(page, '/gym');
  const cdp = await page.context().newCDPSession(page);
  await touch(cdp, 'touchStart', 320, 420);
  for (let i = 1; i <= 8; i++) await touch(cdp, 'touchMove', 320 - i * 15, 422);
  // mid-drag: the preview is on screen, to the right, moving with the finger
  const ghost = page.locator('.swipe-ghost');
  await expect(ghost).toHaveCount(1);
  const box = await ghost.boundingBox();
  expect(box!.x).toBeGreaterThan(100);
  expect(box!.x).toBeLessThan(393);
  const stageX = await page.locator('.stage').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);
  expect(stageX).toBeLessThan(-60);
  for (let i = 9; i <= 14; i++) await touch(cdp, 'touchMove', 320 - i * 15, 422);
  await touch(cdp, 'touchEnd');
  await expect(page).toHaveURL(/\/together/);
  await expect(ghost).toHaveCount(0, { timeout: 2000 });
  expect(await buzz(page)).toBe(0);
});

test('swipe: a short drag springs back and stays', async ({ page }) => {
  await open(page, '/gym');
  const cdp = await page.context().newCDPSession(page);
  await touch(cdp, 'touchStart', 300, 420);
  for (let i = 1; i <= 4; i++) { await touch(cdp, 'touchMove', 300 - i * 10, 421); await page.waitForTimeout(40); }
  await page.waitForTimeout(200);
  await touch(cdp, 'touchEnd');
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/gym/);
  await expect(page.locator('.swipe-ghost')).toHaveCount(0);
});

test('sheet: slides up with a handle, the page behind is locked, dragging it down closes it', async ({ page }) => {
  await open(page, '/tasks');
  await page.getByRole('button', { name: /New/ }).first().click();
  const sheet = page.locator('.sheet');
  await expect(sheet).toBeVisible();
  await expect(page.locator('.sheet-grab')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.classList.contains('sheet-open'))).toBe(true);
  // the sheet lives outside the moving page
  expect(await sheet.evaluate((el) => !el.closest('.route'))).toBe(true);
  await settled(page); // the sheet has finished sliding up before we grab its handle
  const b = (await page.locator('.sheet-grab').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await touch(cdp, 'touchStart', b.x + b.width / 2, b.y + 2);
  for (let i = 1; i <= 10; i++) { await touch(cdp, 'touchMove', b.x + b.width / 2, b.y + 2 + i * 40); await page.waitForTimeout(16); }
  await touch(cdp, 'touchEnd');
  await page.waitForTimeout(100);
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 4000 });
  expect(await page.evaluate(() => document.documentElement.classList.contains('sheet-open'))).toBe(false);
});

test('vibration: a finished habit buzzes once; the switch in Settings turns it off', async ({ page }) => {
  await open(page, '/today');
  const ring = page.locator('.hl li:not(.is-done) .ring').first();
  await ring.click();
  await expect.poll(() => buzz(page)).toBe(1);
  // toasts alone never buzz
  await page.waitForTimeout(300);
  expect(await buzz(page)).toBe(1);
  await page.locator('.topbar-gear').click();
  const sw = page.getByTestId('vibration-switch');
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  const before = await buzz(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator('.tabbar')).not.toHaveClass(/hide/);
  await page.locator('.tabbar a[href="/today"]').click();
  await page.locator('.hl li:not(.is-done) .ring').first().click();
  await page.waitForTimeout(400);
  expect(await buzz(page)).toBe(before);
});

test('toast: slides out instead of vanishing', async ({ page }) => {
  await open(page, '/today');
  await page.locator('.hl li:not(.is-done) .ring').first().click();
  await expect(page.locator('.toast')).toBeVisible();
  await page.locator('.hl li:not(.is-done) .ring').first().click();
  await expect(page.locator('.toast.leaving')).toHaveCount(1, { timeout: 1000 });
});
