import { test, expect, type Page } from '@playwright/test';
import { MODES, SKINS, contrastIssues, expectCleanLayout, layout, shot, visit, watch } from './fixtures';

/* The Together page (couple mode). `?demo=1&couple=1` loads a fake linked partner (Keneisha, 10 days of data); nothing leaves the browser,
   shared writes land in localStorage 'ledger-couple-v1'. Run with your own server: BASE_URL=http://localhost:5413 */

type Item = { collection: string; id: string; data: Record<string, unknown>; deleted: boolean };
const couple = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('ledger-couple-v1') || '{}').state as { items: Record<string, Item>; status: Record<string, unknown> });
const item = async (page: Page, c: string, id: string) => (await couple(page)).items[`${c}/${id}`];
const items = async (page: Page, c: string) => Object.values((await couple(page)).items).filter((i) => i.collection === c && !i.deleted);
const personal = (page: Page) => page.evaluate(() => { window.dispatchEvent(new Event('pagehide')); return JSON.parse(localStorage.getItem('life-tracker-v1') || '{}').state as { xp: { ref?: string; amount: number; date: string }[] }; });
/** Local dates as the app sees them: today, yesterday and this Monday-week. */
const dates = (page: Page) => page.evaluate(() => {
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const n = new Date(); const y = new Date(n); y.setDate(n.getDate() - 1); const m = new Date(n); m.setDate(n.getDate() - ((n.getDay() + 6) % 7));
  return { today: iso(n), yesterday: iso(y), week: iso(m) };
});

async function openTogether(page: Page, query = 'demo=1&couple=1') {
  await page.goto(`/together?${query}`);
  await expect(page.locator('.page-title')).toHaveText('Together');
}
async function expand(page: Page, id: string) {
  const b = page.locator(`[data-sec="${id}"] .tg-sec-btn`);
  if ((await b.getAttribute('aria-expanded')) === 'false') await b.click();
  await expect(b).toHaveAttribute('aria-expanded', 'true');
  return page.locator(`[data-sec="${id}"]`);
}

test('hero shows the duo streak, both people today, freezes and the couple level', async ({ page }) => {
  const w = watch(page);
  await openTogether(page);
  const hero = page.locator('.tg-hero');
  await expect(hero).toContainText('You and Keneisha');
  await expect(page.getByTestId('duo-streak')).toContainText(/\d+\s*day duo streak/i);
  await expect(page.getByTestId('duo-streak')).toContainText(/Best \d+ days?/);
  await expect(page.getByTestId('today-me')).toContainText(/Not yet|Good|Amazing/);
  await expect(page.getByTestId('today-partner')).toContainText(/Not yet|Good|Amazing/);
  await expect(hero).toContainText(/freeze (left|used)|Freeze used/i);
  await expect(page.getByTestId('couple-level')).toContainText(/Couple level\s*\d+/);
  await expect(page.getByTestId('couple-level').getByRole('progressbar')).toBeVisible();
  await expect(hero).toContainText('Good day = all must-dos. Amazing = must-dos + 80%, counts 1.5x.');
  await expect(page.locator('.tg-cell')).toHaveCount(11); // linked 10 days ago: 11 days including today
  w.stop(); expect(w.errors).toEqual([]);
});

test('rewards ladder: sorted, add, claim, edit, remove with undo', async ({ page }) => {
  await openTogether(page);
  const rungs = page.getByTestId('reward');
  await expect(rungs).toHaveCount(8);
  await expect(rungs.first()).toContainText('A dessert, her pick');
  await expect(page.locator('.tg-rung-unlocked')).toHaveCount(0); // 2 points, first rung at 3

  // add a cheap one, which is unlocked at once, then claim it
  await page.getByRole('button', { name: 'Add a reward' }).click();
  await page.getByRole('dialog').getByLabel('Reward', { exact: true }).fill('Ice cream walk');
  await page.getByLabel('Streak points needed').fill('1');
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(rungs).toHaveCount(9);
  await expect(rungs.first()).toContainText('Ice cream walk');
  await expect(rungs.first()).toContainText('Unlocked');
  await rungs.first().getByRole('button', { name: 'Claim' }).click();
  await expect(page.locator('.toast')).toContainText('Claimed: Ice cream walk');
  await expect(rungs.first()).toContainText('Claimed by you');
  const claimed = (await items(page, 'rewards')).find((r) => r.data.title === 'Ice cream walk')!;
  expect(claimed.data.claimedBy).toBe('demo-me');
  expect(claimed.data.claimedAt).toBeTruthy();

  // edit title and points
  await page.getByRole('button', { name: 'Edit reward Movie night' }).click();
  await page.getByRole('dialog').getByLabel('Reward', { exact: true }).fill('Movie night, his pick');
  await page.getByLabel('Streak points needed').fill('8');
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  expect((await item(page, 'rewards', 'ladder-2')).data).toMatchObject({ title: 'Movie night, his pick', at: 8 });

  // remove, then undo
  await page.getByRole('button', { name: 'Edit reward Day trip' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(rungs.filter({ hasText: 'Day trip' })).toHaveCount(0);
  expect((await item(page, 'rewards', 'ladder-7')).deleted).toBe(true);
  await page.locator('.toast-undo').click();
  await expect(rungs.filter({ hasText: 'Day trip' })).toHaveCount(1);
  expect((await item(page, 'rewards', 'ladder-7')).deleted).toBe(false);
});

test('this week: choose a duel, set a stake, see last week, write the review', async ({ page }) => {
  await openTogether(page);
  const { week } = await dates(page);
  const sec = page.locator('[data-sec="week"]');
  await expect(sec.getByRole('radio', { name: 'Points race' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('duel-score')).toContainText('points');
  await sec.getByRole('radio', { name: 'Most good days' }).click();
  await expect(sec.getByRole('radio', { name: 'Most good days' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('duel-score')).toContainText('good days');
  await expect(page.getByTestId('duel-score')).toContainText(/You lead|Keneisha leads|Level/);
  expect((await item(page, 'weeks', week)).data.duel).toBe('goodDays');

  // last week's result (linked 10 days ago, so last week is in range)
  await expect(page.getByTestId('last-week')).toContainText(/won|tie/);

  await page.getByRole('button', { name: 'Set your stake' }).click();
  await page.getByRole('button', { name: 'A 15-minute massage' }).click();
  await expect(page.getByTestId('bet-mine')).toContainText('A 15-minute massage');
  expect((await item(page, 'bets', `${week}:demo-me`)).data).toMatchObject({ week, user: 'demo-me', owes: 'A 15-minute massage' });
  // a custom stake
  await page.getByRole('button', { name: 'Change stake' }).click();
  await page.getByLabel('Your own').fill('Breakfast on Saturday');
  await page.getByRole('button', { name: 'Set', exact: true }).click();
  await expect(page.getByTestId('bet-mine')).toContainText('Breakfast on Saturday');
  await expect(page.getByTestId('bet-partner')).toContainText('has not set one yet');

  await page.getByLabel('One win this week').fill('Gym three times each');
  await page.getByLabel('One thing to fix').fill('Phones away at dinner');
  await page.getByRole('button', { name: 'Save review' }).click();
  await expect(page.getByTestId('review-mine')).toContainText('Gym three times each');
  expect((await item(page, 'reviews', `${week}:demo-me`)).data).toMatchObject({ week, user: 'demo-me', win: 'Gym three times each', fix: 'Phones away at dinner' });
  await expect(page.getByTestId('review-partner')).toContainText('has not written theirs yet');
});

test('shared habits: add one and tick it for today, untick with the ring', async ({ page }) => {
  await openTogether(page);
  const { today } = await dates(page);
  const sec = await expand(page, 'habits');
  await sec.getByRole('button', { name: 'Add a shared habit' }).click();
  await page.getByLabel('Habit you both do').fill('Evening walk');
  await page.getByLabel('XP each').fill('15');
  await page.getByRole('radio', { name: 'Mind' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  const row = page.getByTestId('shared-habit').filter({ hasText: 'Evening walk' });
  await expect(row).toContainText('counts double when you both do it');
  const h = (await items(page, 'habits')).find((x) => x.data.name === 'Evening walk')!;
  expect(h.data).toMatchObject({ xp: 15, stat: 'mind' });
  await row.getByRole('button', { name: /tick for today/ }).click();
  await expect(row.getByRole('img', { name: 'You: done' })).toBeVisible();
  await expect(row.getByRole('img', { name: 'Keneisha: not yet' })).toBeVisible();
  expect((await item(page, 'habitLogs', `${h.id}:${today}:demo-me`)).data).toMatchObject({ habitId: h.id, date: today, user: 'demo-me' });
  await row.getByRole('button', { name: /untick/ }).click();
  await expect(row.getByRole('img', { name: 'You: not yet' })).toBeVisible();
  expect((await item(page, 'habitLogs', `${h.id}:${today}:demo-me`)).deleted).toBe(true);
});

test('shared habit counts double once the partner ticked it too', async ({ page }) => {
  await openTogether(page);
  const { today } = await dates(page);
  // the partner's tick arrives through the couple sync: write it straight into the cache, then reload without the demo reset
  await page.evaluate((t) => {
    const raw = JSON.parse(localStorage.getItem('ledger-couple-v1')!);
    const add = (collection: string, id: string, data: object) => { raw.state.items[`${collection}/${id}`] = { collection, id, data: { ...data, id }, deleted: false, version: 1, author: 'demo-partner', updated_at: new Date().toISOString() }; };
    add('habits', 'sh-walk', { name: 'Walk together', xp: 10, stat: 'body' });
    add('habitLogs', `sh-walk:${t}:demo-partner`, { habitId: 'sh-walk', date: t, user: 'demo-partner' });
    localStorage.setItem('ledger-couple-v1', JSON.stringify(raw));
  }, today);
  await openTogether(page, 'demo=1');
  const row = page.getByTestId('shared-habit').filter({ hasText: 'Walk together' });
  await expect(row.getByRole('img', { name: 'Keneisha: done' })).toBeVisible();
  await row.getByRole('button', { name: /tick for today/ }).click();
  await expect(row).toContainText('Both done today, counts double');
});

test('couple challenge: start one and check in (+5 XP once)', async ({ page }) => {
  await openTogether(page);
  const { today } = await dates(page);
  const sec = await expand(page, 'challenges');
  await sec.getByRole('button', { name: 'Start a challenge' }).click();
  await page.getByRole('button', { name: /No junk food/ }).click();
  const ch = page.getByTestId('challenge').filter({ hasText: 'No junk food' });
  await expect(ch).toContainText('Day 1 of 7');
  await expect(ch.getByRole('progressbar')).toHaveCount(2);
  await ch.getByRole('button', { name: 'Check in today' }).click();
  await expect(ch).toContainText('You checked in today');
  await expect(ch).toContainText('1/7');
  const c = (await items(page, 'challenges')).find((x) => x.data.title === 'No junk food')!;
  expect(c.data).toMatchObject({ days: 7, start: today, createdBy: 'demo-me' });
  expect((await item(page, 'checks', `${c.id}:${today}:demo-me`)).data).toMatchObject({ challengeId: c.id, date: today, user: 'demo-me' });
  const xp = (await personal(page)).xp.filter((e) => e.ref === `check:${c.id}:${today}`);
  expect(xp).toHaveLength(1); expect(xp[0].amount).toBe(5);

  // a custom 30-day challenge
  await sec.getByRole('button', { name: 'Start a challenge' }).click();
  await page.getByLabel('Or your own').fill('No sugar after 8 pm');
  await page.getByRole('radio', { name: '30 days' }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByTestId('challenge').filter({ hasText: 'No sugar after 8 pm' })).toContainText('Day 1 of 30');
});

test('a challenge whose last day passed shows as finished', async ({ page }) => {
  await openTogether(page);
  const { today } = await dates(page);
  await page.evaluate((t) => {
    const raw = JSON.parse(localStorage.getItem('ledger-couple-v1')!);
    const d = new Date(`${t}T12:00:00`); d.setDate(d.getDate() - 9);
    const start = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    raw.state.items['challenges/old'] = { collection: 'challenges', id: 'old', data: { id: 'old', title: 'Screens off by 11 pm', days: 7, start, createdBy: 'demo-partner' }, deleted: false, version: 1 };
    localStorage.setItem('ledger-couple-v1', JSON.stringify(raw));
  }, today);
  await openTogether(page, 'demo=1');
  const sec = await expand(page, 'challenges');
  await expect(sec.getByTestId('challenge').filter({ hasText: 'Screens off' })).toContainText('Finished');
  await expect(sec.getByRole('button', { name: 'Check in today' })).toHaveCount(0);
});

test('shared tasks: add, tick, delete with undo', async ({ page }) => {
  await openTogether(page);
  const sec = await expand(page, 'tasks');
  await sec.getByLabel('New shared task').fill('Book the plumber');
  await sec.getByRole('button', { name: 'Add' }).click();
  const row = page.getByTestId('shared-task').filter({ hasText: 'Book the plumber' });
  await expect(row).toContainText('Added by you');
  await row.getByRole('button', { name: /mark done/ }).click();
  await expect(row).toContainText('Done by you');
  const t = (await items(page, 'tasks')).find((x) => x.data.title === 'Book the plumber')!;
  expect(t.data).toMatchObject({ done: true, doneBy: 'demo-me', addedBy: 'demo-me' });
  expect(t.data.doneAt).toBeTruthy();
  await row.getByRole('button', { name: 'Delete Book the plumber' }).click();
  await expect(row).toHaveCount(0);
  expect((await item(page, 'tasks', t.id)).deleted).toBe(true);
  await page.locator('.toast-undo').click();
  await expect(row).toHaveCount(1);
});

test('date jar: add ideas, draw one (big reveal), mark it done', async ({ page }) => {
  await openTogether(page);
  const sec = await expand(page, 'jar');
  await expect(sec).toContainText('The jar is empty');
  await sec.getByLabel('New date idea').fill('Sunrise at the lake');
  await sec.getByRole('button', { name: 'Add' }).click();
  await expect(sec).toContainText('1 idea in the jar');
  await sec.getByRole('button', { name: 'Draw one' }).click();
  await expect(page.getByTestId('jar-reveal')).toContainText('Sunrise at the lake');
  const idea = (await items(page, 'jar'))[0];
  expect(idea.data).toMatchObject({ text: 'Sunrise at the lake', addedBy: 'demo-me' });
  expect(idea.data.drawnAt).toBeTruthy();
  await sec.getByRole('button', { name: 'We did it' }).click();
  await expect(page.getByTestId('jar-reveal')).toHaveCount(0);
  await expect(sec).toContainText('Done together');
  expect((await item(page, 'jar', idea.id)).data.doneAt).toBeTruthy();
});

test('love-language quests: set one for the partner; one set for me can be done for +15 XP', async ({ page }) => {
  await openTogether(page);
  const sec = await expand(page, 'quests');
  await sec.getByRole('button', { name: 'Set a quest for Keneisha' }).click();
  await page.getByRole('button', { name: 'Write a handwritten note' }).click();
  await expect(page.getByTestId('quests-theirs')).toContainText('Write a handwritten note');
  const q = (await items(page, 'quests'))[0];
  expect(q.data).toMatchObject({ title: 'Write a handwritten note', for: 'demo-partner', by: 'demo-me' });

  // a quest from the partner, for me
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('ledger-couple-v1')!);
    raw.state.items['quests/q-from-k'] = { collection: 'quests', id: 'q-from-k', data: { id: 'q-from-k', title: 'Plan the next date', for: 'demo-me', by: 'demo-partner' }, deleted: false, version: 1, author: 'demo-partner' };
    localStorage.setItem('ledger-couple-v1', JSON.stringify(raw));
  });
  await openTogether(page, 'demo=1');
  const mine = page.getByTestId('quests-mine');
  await expect(mine).toContainText('Plan the next date');
  await mine.getByRole('button', { name: 'Done' }).click();
  await expect(mine).toContainText('Done');
  expect((await item(page, 'quests', 'q-from-k')).data.done).toBe(true);
  const xp = (await personal(page)).xp.filter((e) => e.ref === 'quest:q-from-k');
  expect(xp).toHaveLength(1); expect(xp[0].amount).toBe(15);
});

test('gratitude: write today\'s note (+5 XP once); the partner\'s note from yesterday shows', async ({ page }) => {
  await openTogether(page);
  const { today, yesterday } = await dates(page);
  await page.getByLabel('Gratitude note to Keneisha').fill('Thank you for the soup when I was ill');
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(page.getByTestId('gratitude-mine')).toContainText('Thank you for the soup');
  expect((await item(page, 'gratitude', `${today}:demo-me`)).data).toMatchObject({ from: 'demo-me', to: 'demo-partner', date: today });
  let xp = (await personal(page)).xp.filter((e) => e.ref === `gratitude:${today}`);
  expect(xp).toHaveLength(1); expect(xp[0].amount).toBe(5);
  // editing does not pay twice
  await page.getByTestId('gratitude-mine').getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Gratitude note to Keneisha').fill('Thank you for the soup, and the blanket');
  await page.getByRole('button', { name: 'Save note' }).click();
  xp = (await personal(page)).xp.filter((e) => e.ref === `gratitude:${today}`);
  expect(xp).toHaveLength(1);

  // the partner's notes: yesterday's shows, today's waits until tomorrow
  await page.evaluate(([y, t]) => {
    const raw = JSON.parse(localStorage.getItem('ledger-couple-v1')!);
    raw.state.items[`gratitude/${y}:demo-partner`] = { collection: 'gratitude', id: `${y}:demo-partner`, data: { from: 'demo-partner', to: 'demo-me', date: y, text: 'You made me laugh all evening' }, deleted: false, version: 1 };
    raw.state.items[`gratitude/${t}:demo-partner`] = { collection: 'gratitude', id: `${t}:demo-partner`, data: { from: 'demo-partner', to: 'demo-me', date: t, text: 'A secret for tomorrow' }, deleted: false, version: 1 };
    localStorage.setItem('ledger-couple-v1', JSON.stringify(raw));
  }, [yesterday, today]);
  await openTogether(page, 'demo=1');
  await expect(page.getByTestId('gratitude-partner')).toContainText('You made me laugh all evening');
  await expect(page.getByTestId('gratitude-partner')).toContainText('Written yesterday');
  await expect(page.getByTestId('gratitude-partner')).not.toContainText('A secret for tomorrow');
});

test('rescue appears only when the partner missed yesterday, once a month', async ({ page }) => {
  await openTogether(page);
  const { yesterday } = await dates(page);
  await expect(page.getByTestId('rescue')).toHaveCount(0); // in the demo Keneisha had a good day yesterday
  // make Keneisha miss yesterday
  await page.evaluate((y) => {
    const raw = JSON.parse(localStorage.getItem('ledger-couple-v1')!);
    raw.state.partner.habitLogs = raw.state.partner.habitLogs.filter((l: { date: string }) => l.date !== y);
    localStorage.setItem('ledger-couple-v1', JSON.stringify(raw));
  }, yesterday);
  await openTogether(page, 'demo=1');
  const r = page.getByTestId('rescue');
  await expect(r).toContainText('Keneisha missed yesterday');
  await r.getByRole('button', { name: "Carry Keneisha's yesterday" }).click();
  await expect(r).toHaveCount(0);
  expect((await item(page, 'rescues', `${yesterday}:demo-partner`)).data).toMatchObject({ date: yesterday, for: 'demo-partner', by: 'demo-me' });
  // the carried day no longer counts against the streak, and the rescue is not offered again this month
  await page.reload();
  await expect(page.locator('.page-title')).toHaveText('Together');
  await expect(page.getByTestId('rescue')).toHaveCount(0);
});

test('badges and the year in review are computed from the data', async ({ page }) => {
  await openTogether(page);
  const b = await expand(page, 'badges');
  await expect(b.getByTestId('badge')).toHaveCount(12);
  await expect(b.locator('[data-earned="true"]').filter({ hasText: 'Linked up' })).toHaveCount(1);
  await expect(b.locator('[data-earned="false"]').filter({ hasText: 'Hundred club' })).toHaveCount(1);
  const y = await expand(page, 'year');
  await expect(y.getByTestId('year')).toContainText('Days linked');
  await expect(y.getByTestId('year')).toContainText('Duels won');
  // claiming a reward earns "First reward"
  await page.getByRole('button', { name: 'Add a reward' }).click();
  await page.getByRole('dialog').getByLabel('Reward', { exact: true }).fill('Tea');
  await page.getByLabel('Streak points needed').fill('1');
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByTestId('reward').first().getByRole('button', { name: 'Claim' }).click();
  await expect(b.locator('[data-earned="true"]').filter({ hasText: 'First reward' })).toHaveCount(1);
});

test('sections collapse and remember it', async ({ page }) => {
  await openTogether(page);
  const btn = page.locator('[data-sec="rewards"] .tg-sec-btn');
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  await btn.click();
  await expect(page.getByTestId('reward')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('[data-sec="rewards"] .tg-sec-btn')).toHaveAttribute('aria-expanded', 'false');
});

test('not linked: explains couple mode, with no invite code to enter', async ({ page }) => {
  await openTogether(page, 'demo=1');
  const box = page.getByTestId('not-linked');
  await expect(box).toBeVisible();
  await expect(box).toContainText('no code to enter');
  await expect(box.getByRole('link')).toHaveCount(0);
});

test('archive: the shared history is read-only', async ({ page }) => {
  await openTogether(page);
  await page.getByLabel('Gratitude note to Keneisha').fill('For every Sunday walk');
  await page.getByRole('button', { name: 'Save note' }).click();
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('ledger-couple-v1')!);
    raw.state.status = { ...raw.state.status, linked: false, archive: true, ended_at: new Date().toISOString() };
    localStorage.setItem('ledger-couple-v1', JSON.stringify(raw));
  });
  await openTogether(page, 'demo=1');
  const a = page.getByTestId('archive');
  await expect(a).toContainText('no longer linked');
  await expect(a).toContainText('read-only');
  await expect(a).toContainText('For every Sunday walk');
  await expect(a.getByRole('button')).toHaveCount(0);
  await expect(a.locator('input, textarea')).toHaveCount(0);
});

/** Shared items in every state, written straight into the couple cache (the next load must not pass couple=1, which resets it). */
async function seedEverything(page: Page) {
  await page.evaluate(() => {
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const n = new Date(); const y = new Date(n); y.setDate(n.getDate() - 1); const m = new Date(n); m.setDate(n.getDate() - ((n.getDay() + 6) % 7));
    const t = iso(n), yd = iso(y), wk = iso(m), at = n.toISOString();
    const raw = JSON.parse(localStorage.getItem('ledger-couple-v1')!);
    const add = (collection: string, id: string, data: object) => { raw.state.items[`${collection}/${id}`] = { collection, id, data: { ...data, id }, deleted: false, version: 1, updated_at: at }; };
    add('rewards', 'r-open', { title: 'Ice cream walk', at: 1 });
    add('rewards', 'r-done', { title: 'Tea at the old place', at: 0.5, claimedAt: at, claimedBy: 'demo-partner' });
    add('habits', 'sh1', { name: 'Evening walk', xp: 10, stat: 'body' });
    add('habits', 'sh2', { name: 'Read together', xp: 10, stat: 'mind' });
    for (const u of ['demo-me', 'demo-partner']) add('habitLogs', `sh1:${t}:${u}`, { habitId: 'sh1', date: t, user: u });
    add('habitLogs', `sh2:${t}:demo-partner`, { habitId: 'sh2', date: t, user: 'demo-partner' });
    add('challenges', 'ch1', { title: 'No junk food', days: 7, start: yd, createdBy: 'demo-me' });
    add('checks', `ch1:${yd}:demo-me`, { challengeId: 'ch1', date: yd, user: 'demo-me' });
    add('checks', `ch1:${t}:demo-partner`, { challengeId: 'ch1', date: t, user: 'demo-partner' });
    add('challenges', 'ch0', { title: 'Screens off by 11 pm', days: 7, start: '2026-01-01', createdBy: 'demo-partner' });
    add('tasks', 'tk1', { title: 'Book the plumber', done: false, addedBy: 'demo-partner' });
    add('tasks', 'tk2', { title: 'Buy a gift for Mum', done: true, doneAt: at, doneBy: 'demo-me', addedBy: 'demo-me' });
    add('jar', 'j1', { text: 'Sunrise at the lake with a flask of chai', addedBy: 'demo-me', drawnAt: at });
    add('jar', 'j2', { text: 'Pottery class', addedBy: 'demo-partner' });
    add('jar', 'j3', { text: 'Night market', addedBy: 'demo-partner', drawnAt: at, doneAt: at });
    add('quests', 'q1', { title: 'Plan the next date', for: 'demo-me', by: 'demo-partner' });
    add('quests', 'q2', { title: 'Make them a playlist', for: 'demo-me', by: 'demo-partner', done: true, doneAt: at });
    add('quests', 'q3', { title: 'Write a handwritten note', for: 'demo-partner', by: 'demo-me' });
    add('gratitude', `${yd}:demo-partner`, { from: 'demo-partner', to: 'demo-me', date: yd, text: 'You made me laugh all evening' });
    add('gratitude', `${t}:demo-me`, { from: 'demo-me', to: 'demo-partner', date: t, text: 'Thank you for the soup' });
    add('weeks', wk, { duel: 'best7' });
    add('bets', `${wk}:demo-me`, { week: wk, user: 'demo-me', owes: 'A 15-minute massage' });
    add('bets', `${wk}:demo-partner`, { week: wk, user: 'demo-partner', owes: 'Cooks dinner, or a breakfast in bed' });
    add('reviews', `${wk}:demo-partner`, { week: wk, user: 'demo-partner', win: 'Three gym days', fix: 'Bed by 11' });
    add('reviews', `${wk}:demo-me`, { week: wk, user: 'demo-me', win: 'Rehab every day', fix: 'Less phone at dinner' });
    raw.state.partner.habitLogs = raw.state.partner.habitLogs.filter((l: { date: string }) => l.date !== yd); // so the rescue card shows
    localStorage.setItem('ledger-couple-v1', JSON.stringify(raw));
  });
}

/* ---------- layout and contrast over every skin x mode ---------- */
for (const skin of SKINS) for (const mode of MODES) {
  test(`together matrix · ${skin} · ${mode}`, async ({ page }, info) => {
    const w = watch(page);
    await visit(page, '/together', skin, mode, 'couple=1');
    await expect(page.locator('.tg-hero')).toBeVisible();
    // fill every module so its busy states (unlocked, claimed, ticked, drawn, notes, reviews) are measured too
    await seedEverything(page);
    await visit(page, '/together', skin, mode);
    await expect(page.getByTestId('rescue')).toBeVisible();
    // open every section so all of it is measured
    for (let i = 0; i < 12 && (await page.locator('.tg-sec-btn[aria-expanded="false"]').count()); i++) await page.locator('.tg-sec-btn[aria-expanded="false"]').first().click();
    await expect(page.getByTestId('jar-reveal')).toBeVisible();
    // measure the settled page: no element may be caught mid-animation (the jar reveal scales in)
    await page.addStyleTag({ content: '*{animation:none!important;transition:none!important}' });
    const touch = info.project.name !== 'desktop';
    expectCleanLayout(await layout(page, { touch }), `/together ${skin} ${mode}`);
    if (touch) {
      const small = await page.evaluate(() => [...document.querySelectorAll('.tg button, .tg a, .tg input, .tg textarea')].map((el) => {
        const r = el.getBoundingClientRect(); const b = getComputedStyle(el, '::before');
        const pad = b.content !== 'none' && b.position === 'absolute' ? 14 : 0;
        return r.width && (r.height + pad < 44 || r.width + pad < 44) ? `${el.tagName}.${(el as HTMLElement).className}:${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 20)} ${Math.round(r.width)}x${Math.round(r.height)}` : '';
      }).filter(Boolean));
      expect(small, 'tap targets under 44px').toEqual([]);
    }
    expect(await contrastIssues(page, '.tg'), 'contrast').toEqual([]);
    if (process.env.SHOTS) await shot(page, info, `together-${skin}-${mode}`, true);
    w.stop();
    expect(w.errors, 'console/page errors').toEqual([]);
  });
}
