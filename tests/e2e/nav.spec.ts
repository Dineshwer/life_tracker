import { test, expect, type Page } from '@playwright/test';
import { MODES, SKINS, contrastIssues, expectCleanLayout, layout, visit } from './fixtures';

/* Phone navigation: five sections on the bottom bar (reorderable), page tabs at the top, your initial and the gear, badges,
   long-press quick actions, swiping between sections, and the bar hiding while you scroll down. */
const STORE = 'life-tracker-v1';
const bar = (page: Page) => page.locator('.tabbar');
const labels = (page: Page) => bar(page).locator('.tab > span:last-child').allInnerTexts();
const open = async (page: Page, path: string, q = 'demo=1') => { await page.clock.setFixedTime(new Date('2026-03-10T10:00:00')); await page.goto(`${path}?${q}`); await expect(page.locator('.main')).toBeVisible(); };

/** A real touch swipe through the Chrome DevTools protocol (the phone project has touch). */
async function swipe(page: Page, from: [number, number], to: [number, number], steps = 8) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from[0], y: from[1] }] });
  for (let i = 1; i <= steps; i++) {
    const x = from[0] + ((to[0] - from[0]) * i) / steps, y = from[1] + ((to[1] - from[1]) * i) / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(450);
}

test.describe('phone navigation', () => {
  test.skip(({ isMobile }) => !isMobile, 'the bottom bar and swipes are phone-only');

  test('bar: five sections in the default order, no More; top tabs, initial and gear', async ({ page }) => {
    await open(page, '/today');
    expect((await labels(page)).map((l) => l.toLowerCase())).toEqual(['today', 'gym', 'us', 'mind', 'tasks']);
    await expect(page.getByRole('button', { name: 'More' })).toHaveCount(0);
    await page.locator('.topbar-tab', { hasText: 'Habits' }).click();
    await expect(page).toHaveURL(/\/habits/);
    await expect(bar(page).locator('.tab.on')).toContainText(/today/i);
    await page.getByRole('link', { name: /You: character/ }).click();
    await expect(page).toHaveURL(/\/character/);
    await expect(page.locator('.topbar-tab')).toHaveText(['Character', 'Rewards', 'The 1,000']);
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/\/settings/);
    await bar(page).locator('.tab', { hasText: /mind/i }).click();
    await expect(page).toHaveURL(/\/entertainment/);
    await expect(page.locator('.topbar-tab')).toHaveText(['Videos', 'Journal', 'Books']);
  });

  test('reorder in Settings changes the bar (and is saved)', async ({ page }) => {
    await open(page, '/settings');
    await page.getByRole('button', { name: 'Move Tasks up' }).click();
    await page.getByRole('button', { name: 'Move Tasks up' }).click();
    expect((await labels(page)).map((l) => l.toLowerCase())).toEqual(['today', 'gym', 'tasks', 'us', 'mind']);
    const kv = await page.evaluate((k) => { window.dispatchEvent(new Event('pagehide')); return JSON.parse(localStorage.getItem(k) || '{}').state.kv; }, STORE);
    expect(JSON.parse(kv.find((x: { id: string }) => x.id === 'ledger-nav-order').value)).toEqual(['today', 'gym', 'tasks', 'us', 'mind']);
  });

  test('badges: tasks left, a dot for an unread cheer', async ({ page }) => {
    await open(page, '/today', 'demo=1&couple=1');
    await expect(bar(page).locator('.tab', { hasText: /^us$/i }).locator('.tab-dot')).toHaveCount(1);
    await page.evaluate(() => {
      const k = 'life-tracker-v1'; window.dispatchEvent(new Event('pagehide'));
      const p = JSON.parse(localStorage.getItem(k) || '{}');
      p.state.tasks = [1, 2, 3].map((i) => ({ id: 'tb' + i, title: 'Task ' + i, done: false, context: 'personal', tags: [], effort: 1, stat: 'mind', date: '2026-03-10' }));
      localStorage.setItem(k, JSON.stringify(p));
    });
    await page.reload();
    await expect(bar(page).locator('.tab', { hasText: /tasks/i }).locator('.tab-n')).toHaveText('3');
  });

  test('long-press Tasks opens Add a task; a short tap still navigates', async ({ page }) => {
    await open(page, '/today');
    const t = bar(page).locator('.tab', { hasText: /tasks/i });
    const b = (await t.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up();
    const sheet = page.getByRole('dialog', { name: 'Add a task' });
    await expect(sheet).toBeVisible();
    await expect(page).toHaveURL(/\/today/);
    await sheet.getByRole('textbox').fill('Call the bank');
    await sheet.getByRole('button', { name: 'Add for today' }).click();
    await expect(page.locator('.toast')).toContainText('Added for today: Call the bank');
    await t.click();
    await expect(page).toHaveURL(/\/tasks/);
  });

  test('long-press Today opens the mood check-in even when this slot is logged', async ({ page }) => {
    await open(page, '/habits');
    const t = bar(page).locator('.tab', { hasText: /today/i }); const b = (await t.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up();
    await expect(page.getByTestId('mood-prompt')).toBeVisible();
  });

  test('swipe left / right moves to the next / previous section in bar order', async ({ page }) => {
    await open(page, '/today');
    const vw = page.viewportSize()!.width;
    await swipe(page, [vw * 0.8, 420], [vw * 0.15, 430]);
    await expect(page).toHaveURL(/\/gym/);
    await swipe(page, [vw * 0.8, 420], [vw * 0.15, 425]);
    await expect(page).toHaveURL(/\/together/);
    await swipe(page, [vw * 0.2, 420], [vw * 0.85, 425]);
    await expect(page).toHaveURL(/\/gym/);
    // the first section has nothing to its left: it springs back
    await bar(page).locator('.tab', { hasText: /today/i }).click();
    await expect(page).toHaveURL(/\/today/);
    await page.waitForTimeout(300);
    await swipe(page, [vw * 0.2, 420], [vw * 0.85, 425]);
    await expect(page).toHaveURL(/\/today/);
  });

  test('no section change for a vertical scroll, a short drag, or a swipe from the screen edge', async ({ page }) => {
    await open(page, '/today');
    const vw = page.viewportSize()!.width;
    await swipe(page, [vw * 0.6, 600], [vw * 0.45, 200]); // mostly vertical
    await expect(page).toHaveURL(/\/today/);
    await swipe(page, [vw * 0.6, 420], [vw * 0.5, 422], 3); // too short
    await expect(page).toHaveURL(/\/today/);
    await swipe(page, [vw - 8, 420], [vw * 0.1, 425]); // from the edge: the phone's Back gesture
    await expect(page).toHaveURL(/\/today/);
    await expect(page.locator('.main')).not.toHaveAttribute('style', /translate/);
  });

  test('the bar hides while scrolling down and comes back scrolling up', async ({ page }) => {
    await open(page, '/habits');
    await page.evaluate(() => { document.body.style.minHeight = '4000px'; });
    await page.mouse.wheel(0, 900); await page.waitForTimeout(300);
    await expect(bar(page)).toHaveClass(/hide/);
    await page.mouse.wheel(0, -400); await page.waitForTimeout(300);
    await expect(bar(page)).not.toHaveClass(/hide/);
  });

  test('a hidden page leaves its section tabs (her setup: no The one)', async ({ page }) => {
    await open(page, '/settings');
    await page.getByRole('switch', { name: /^The one/ }).click();
    await page.mouse.wheel(0, -5000); await page.waitForTimeout(300); // scrolling back up brings the bar back
    await bar(page).locator('.tab', { hasText: /gym/i }).click();
    await expect(page.locator('.topbar-tabs')).toHaveCount(0);
  });
});

for (const skin of SKINS) for (const mode of MODES) {
  test(`nav matrix · ${skin} · ${mode}`, async ({ page }, info) => {
    test.skip(info.project.name === 'desktop', 'phone navigation');
    await page.clock.setFixedTime(new Date('2026-03-10T10:00:00'));
    await visit(page, '/today', skin, mode, 'couple=1');
    await expect(page.locator('.topbar')).toBeVisible();
    expectCleanLayout(await layout(page, { touch: true }), `nav today ${skin} ${mode}`);
    expect([...await contrastIssues(page, '.topbar'), ...await contrastIssues(page, '.tabbar')], 'nav contrast').toEqual([]);
    await visit(page, '/entertainment', skin, mode);
    expect(await contrastIssues(page, '.topbar'), 'mind tabs contrast').toEqual([]);
  });
}
