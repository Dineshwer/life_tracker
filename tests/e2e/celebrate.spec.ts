import { test, expect, type Page } from '@playwright/test';
import { contrastIssues } from './fixtures';

/* Celebrations: small wins (burst + card), big wins (full screen, tap to skip), partner wins, once per win, never on load. */

// the burst and full-screen moment are motion: check them with motion on (the reduce-motion case sets it per test)
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

const KEY = 'life-tracker-v1';
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const TODAY = () => iso(new Date());
const rejRows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, date: TODAY(), createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(), what: `Ask ${i + 1}` }));
async function seed(page: Page, state: Record<string, unknown>) {
  await page.addInitScript(([k, s]) => { if (!localStorage.getItem(k as string)) localStorage.setItem(k as string, JSON.stringify({ state: s, version: 2 })); }, [KEY, state] as const);
}
const cel = (page: Page) => page.getByTestId('celebration');
async function logRejection(page: Page, what: string) {
  await page.getByLabel('What did you do to get it?').fill(what);
  await page.getByRole('button', { name: 'Log rejection' }).click();
}

test('QA: a small win shows a card with a burst and leaves by itself', async ({ page }) => {
  await page.goto('/today?celebrate=allhabits&skin=rings&mode=dark');
  await expect(cel(page)).toBeVisible();
  await expect(cel(page)).toHaveAttribute('data-kind', 'allhabits');
  await expect(cel(page)).toContainText('Every habit done');
  await expect(page.locator('.cel-burst > span')).toHaveCount(28);
  await expect(cel(page)).toHaveCount(0, { timeout: 4000 });
});

test('QA: a big win is full screen and a tap skips it', async ({ page }) => {
  await page.goto('/today?celebrate=levelup&hold=1&skin=rings&mode=dark'); // held: only a tap closes it
  const d = page.getByRole('dialog', { name: 'Level up' });
  await expect(d).toBeVisible();
  await expect(d.locator('.cel-big-value')).toHaveText('12');
  await d.click();
  await expect(d).toHaveCount(0, { timeout: 1000 });
  await expect(cel(page)).toHaveCount(0);
});

test('a big win leaves by itself after ~2.5 s', async ({ page }) => {
  await page.goto('/today?celebrate=rej100');
  await expect(cel(page)).toBeVisible();
  await expect(cel(page)).toHaveCount(0, { timeout: 4000 });
});

for (const [skin, mode] of [['rings', 'dark'], ['rings', 'light'], ['paper', 'light']] as const) {
  test(`QA: big win readable · ${skin} · ${mode}`, async ({ page }) => {
    await page.goto(`/today?celebrate=duo&hold=1&skin=${skin}&mode=${mode}`);
    await expect(cel(page)).toBeVisible();
    await page.waitForTimeout(1200); // entry finished
    expect(await contrastIssues(page, '.cel-big')).toEqual([]);
  });
}

test('QA: partner win names them', async ({ page }) => {
  await page.goto('/today?celebrate=partner');
  await expect(cel(page)).toContainText('Keneisha levelled up');
  await expect(cel(page)).toHaveClass(/cel-partner/);
});

for (const [skin, mode] of [['rings', 'light'], ['canopy', 'dark'], ['paper', 'light'], ['arcade', 'dark']] as const) {
  test(`QA: small card readable · ${skin} · ${mode}`, async ({ page }) => {
    await page.goto(`/today?celebrate=pr&hold=1&skin=${skin}&mode=${mode}`);
    await expect(cel(page)).toBeVisible();
    await page.waitForTimeout(600);
    expect(await contrastIssues(page, '.cel-card')).toEqual([]);
  });
}

test('reduced motion: no particles, still shows the card', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/today?celebrate=duo');
  await expect(cel(page)).toBeVisible();
  await expect(page.locator('.cel-burst')).toHaveCount(0);
  await expect(page.locator('.cel-wave')).toHaveCount(0);
});

test('the 10th rejection celebrates once; loading with 10 already does not', async ({ page }) => {
  await seed(page, { rejections: rejRows(9) });
  await page.goto('/rejections');
  await page.waitForTimeout(800);
  await expect(cel(page)).toHaveCount(0);
  await logRejection(page, 'Asked for a table by the window');
  await expect(cel(page)).toBeVisible();
  await expect(cel(page)).toHaveAttribute('data-kind', 'rej10');
  await expect(cel(page)).toContainText('10 rejections');
  await page.reload();
  await page.waitForTimeout(1200);
  await expect(cel(page)).toHaveCount(0);
});

test('the 100th rejection is a full-screen moment', async ({ page }) => {
  await seed(page, { rejections: rejRows(99) });
  await page.goto('/rejections');
  await logRejection(page, 'One hundred');
  const d = page.getByRole('dialog', { name: '100 rejections' });
  await expect(d).toBeVisible();
  await expect(d.locator('.cel-big-value')).toHaveText('100');
});

test('a demo load, a reload, and moving around never celebrate on their own', async ({ page }) => {
  await page.goto('/today?demo=1');
  await page.waitForTimeout(1500);
  await expect(cel(page)).toHaveCount(0);
  await page.goto('/together?demo=1&couple=1');
  await page.waitForTimeout(1500);
  await expect(cel(page)).toHaveCount(0);
});
