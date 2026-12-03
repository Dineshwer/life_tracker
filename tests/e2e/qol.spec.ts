import { test, expect, type Page } from '@playwright/test';

/** Quality-of-life connections: a gym set ticks the Gym habit, record XP follows edits/deletes, a journal entry ticks the Journal habit. Empty account. */
const KEY = 'life-tracker-v1';
const DAY = '2026-11-09';
const store = (page: Page) => page.evaluate((k) => { window.dispatchEvent(new Event('pagehide')); return JSON.parse(localStorage.getItem(k) ?? '{}').state ?? {}; }, KEY);
const open = async (page: Page, route: string) => {
  await page.clock.setFixedTime(new Date(`${DAY}T10:00:00`));
  await page.goto(`${route}?skin=canopy&mode=dark`);
  await expect(page.locator('.main')).toBeVisible();
};

test('gym: the first set ticks the Gym habit; deleting a set takes back record XP that no longer counts', async ({ page }) => {
  await open(page, '/gym');
  const r = page.locator('.acc-row', { has: page.locator('.acc-h[aria-expanded="true"]') }).first();
  await expect(r.locator('.acc-body')).toBeVisible();
  const entry = r.locator('.lg-set.now');
  const fill = async (reps: string) => {
    const w = entry.getByLabel('Weight in kg');
    if (await w.count()) await w.fill('20');
    await entry.locator('input').last().fill(reps);
    await entry.locator('.lg-log').click();
  };
  await fill('3');
  await expect(page.locator('.toast')).toContainText('Gym habit ticked: minimum');
  let s = await store(page);
  expect(s.habitLogs.find((l: { habitId: string }) => l.habitId === 'gym')?.level).toBe('min');
  await fill('8'); // more than the first set today: a record
  s = await store(page);
  const prRefs = () => (s.xp as { ref?: string }[]).filter((e) => e.ref?.startsWith('pr:')).map((e) => e.ref);
  expect(prRefs()).toHaveLength(1);
  // delete the first set: the 8 becomes the first-ever set, which is never a record
  await r.getByRole('button', { name: 'Delete set' }).first().click();
  await expect(page.locator('.toast')).toContainText('Record XP taken back');
  s = await store(page);
  expect(prRefs()).toHaveLength(0);
});

test('journal: a sentence ticks the Journal habit at the minimum, about half a page makes it full', async ({ page }) => {
  await open(page, '/journal');
  const area = page.getByLabel('Journal entry');
  await area.fill('Today was a good day.');
  await area.blur();
  await expect(page.locator('.toast')).toContainText('Journal habit ticked: minimum');
  let s = await store(page);
  expect(s.habitLogs.find((l: { habitId: string }) => l.habitId === 'journal')?.level).toBe('min');
  await area.fill(Array.from({ length: 160 }, (_, i) => `word${i}`).join(' '));
  await area.blur();
  await expect(page.locator('.toast')).toContainText('Journal habit ticked: full');
  s = await store(page);
  expect(s.habitLogs.find((l: { habitId: string }) => l.habitId === 'journal')?.level).toBe('full');
  // deleting text never unticks it
  await area.fill('');
  await area.blur();
  s = await store(page);
  expect(s.habitLogs.find((l: { habitId: string }) => l.habitId === 'journal')?.level).toBe('full');
});
