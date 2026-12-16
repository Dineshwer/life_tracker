import { test, expect, type Page } from '@playwright/test';
import { MODES, SKINS, contrastIssues, expectCleanLayout, layout, shot, visit, watch } from './fixtures';

/* Couple mode on Today (partner card, cheers, mood check-in, 9 pm nudge) and Settings (partner, tabs, starter pack).
   Local runs have no cloud: ?couple=1 loads a fake linked partner (src/couple/demo.ts) on every page load. */

const COUPLE = 'ledger-couple-v1';
const STORE = 'life-tracker-v1';
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- persisted JSON, read loosely
type Any = Record<string, any>;
const readKey = (page: Page, k: string) => page.evaluate((key) => { window.dispatchEvent(new Event('pagehide')); return JSON.parse(localStorage.getItem(key) || '{}') as { state: Any }; }, k);
const noAnim = (page: Page) => page.addStyleTag({ content: '*{animation:none!important;transition:none!important}' });

async function open(page: Page, url: string, at = '2026-03-10T10:00:00') {
  await page.clock.setFixedTime(new Date(at));
  await page.goto(url);
  await page.evaluate(() => (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready);
}

/* ---------- Today ---------- */
test('couple tiles: duo streak, partner day, this week and next reward, each opens Together', async ({ page }) => {
  const w = watch(page);
  await open(page, '/today?demo=1&couple=1');
  const tiles = page.getByTestId('couple-tiles');
  await expect(tiles).toBeVisible();
  await expect(page.getByTestId('duo-streak')).toContainText(/\d+ days/);
  // demo partner ticked rehab and morning skin care today: 2 done
  await expect(page.getByTestId('partner-day')).toContainText('Keneisha today');
  await expect(page.getByTestId('partner-day').locator('.ct-big')).toHaveText(/^2\/\d+$/);
  await expect(page.getByTestId('duel-tile')).toContainText('This week');
  await expect(page.getByTestId('reward-tile')).toContainText('Next reward');
  for (const id of ['duo-streak', 'partner-day', 'duel-tile', 'reward-tile']) await expect(page.getByTestId(id)).toHaveAttribute('href', '/together');
  await page.getByTestId('reward-tile').click();
  await expect(page).toHaveURL(/\/together/);
  // decluttered Today: habits due first, no day line, The one or quick wins
  await page.goto('/today?demo=1&couple=1');
  const labels = (await page.locator('.t-grid .section-header .label:first-child').allInnerTexts()).map((l) => l.toLowerCase());
  expect(labels[0]).toBe('habits due');
  for (const gone of ['day line', 'the one', 'quick wins', 'xp today']) expect(labels).not.toContain(gone);
  await expect(page.locator('.rj-widget')).toHaveAttribute('href', '/rejections');
  w.stop(); expect(w.errors).toEqual([]);
});

test('no partner card or cheers when not linked; the mood check-in is always there', async ({ page }) => {
  await open(page, '/today?demo=1');
  await expect(page.locator('.today .hero')).toBeVisible();
  await expect(page.getByTestId('couple-tiles')).toHaveCount(0);
  await expect(page.getByTestId('cheer-banner')).toHaveCount(0);
  await expect(page.getByTestId('mood-checkin')).toBeVisible();
});

test('cheer sheet sends a shared cheer and toasts', async ({ page }) => {
  await open(page, '/today?demo=1&couple=1');
  await page.getByRole('button', { name: 'Cheer Keneisha' }).click();
  const sheet = page.getByRole('dialog', { name: 'Cheer Keneisha' });
  for (const l of ['Keep going', 'Proud of you', "You've got this", 'Missing you']) await expect(sheet.getByRole('button', { name: l })).toBeVisible();
  await sheet.getByRole('button', { name: 'Proud of you' }).click();
  await expect(page.locator('.toast')).toContainText('Cheer sent');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  let st = (await readKey(page, COUPLE)).state;
  let sent = Object.values(st.items as Any).filter((i: Any) => i.collection === 'cheers' && i.data.from === 'demo-me');
  expect(sent).toHaveLength(1);
  expect(sent[0].data).toMatchObject({ from: 'demo-me', to: 'demo-partner', text: 'Proud of you' });
  expect(typeof sent[0].data.at).toBe('string');
  expect(st.pending.some((p: Any) => p.collection === 'cheers')).toBe(true);
  // a custom line
  await page.getByRole('button', { name: 'Cheer Keneisha' }).click();
  await page.getByRole('dialog').getByPlaceholder('A few words').fill('Dinner is on me');
  await page.getByRole('dialog').getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('.toast')).toContainText('Cheer sent');
  st = (await readKey(page, COUPLE)).state;
  sent = Object.values(st.items as Any).filter((i: Any) => i.collection === 'cheers' && i.data.from === 'demo-me');
  expect(sent.map((s: Any) => s.data.text).sort()).toEqual(['Dinner is on me', 'Proud of you']);
});

test('a received cheer shows as a banner; dismissing it sets seenAt', async ({ page }) => {
  await open(page, '/today?demo=1&couple=1');
  const banner = page.getByTestId('cheer-banner');
  await expect(banner).toHaveCount(1);
  await expect(banner).toContainText('Keneisha: Keep going, you have got this');
  // the banner sits above the hero
  const [b, h] = await Promise.all([banner.boundingBox(), page.locator('.hero').boundingBox()]);
  expect(b!.y).toBeLessThan(h!.y);
  await banner.getByRole('button', { name: /Dismiss the cheer/ }).click();
  await expect(banner).toHaveCount(0);
  const st = (await readKey(page, COUPLE)).state;
  expect(st.items['cheers/c1'].data.seenAt).toBeTruthy();
  expect(st.items['cheers/c1'].data.text).toBe('Keep going, you have got this');
});

test('mood check-in logs a level with a word, and tapping it again clears it', async ({ page }) => {
  await open(page, '/today?demo=1', '2026-03-10T14:20:00'); // afternoon
  const mood = page.getByTestId('mood-checkin');
  await expect(mood).toContainText('How are you this afternoon?');
  await mood.getByRole('button', { name: 'All check-ins' }).click();
  await expect(mood.locator('.mood-slot.now')).toHaveAttribute('data-slot', 'afternoon');
  await expect(mood.locator('.mood-slot.on')).toHaveAttribute('data-slot', 'afternoon');
  await mood.getByRole('button', { name: 'Good' }).click();
  await expect(mood.getByRole('button', { name: 'Good' })).toHaveAttribute('aria-pressed', 'true');
  await expect(mood.locator('[data-slot="afternoon"]')).toContainText('Good');
  let s = (await readKey(page, STORE)).state;
  expect(s.moods.filter((m: Any) => m.date === '2026-03-10')).toMatchObject([{ slot: 'afternoon', mood: 4 }]);
  await mood.getByRole('textbox').fill('calm');
  await mood.getByRole('textbox').press('Enter');
  await expect(mood.locator('[data-slot="afternoon"]')).toContainText('Good, calm');
  s = (await readKey(page, STORE)).state;
  expect(s.moods.find((m: Any) => m.id === 'mood:2026-03-10:afternoon')).toMatchObject({ mood: 4, word: 'calm' });
  // another slot
  await mood.locator('[data-slot="morning"]').click();
  await mood.getByRole('button', { name: 'Meh' }).click();
  await expect(mood.locator('[data-slot="morning"]')).toContainText('Meh');
  // clear the afternoon
  await mood.locator('[data-slot="afternoon"]').click();
  await mood.getByRole('button', { name: 'Good' }).click();
  await expect(mood.getByRole('button', { name: 'Good' })).toHaveAttribute('aria-pressed', 'false');
  await expect(mood.locator('[data-slot="afternoon"]')).toContainText('Not logged');
  s = (await readKey(page, STORE)).state;
  expect(s.moods.filter((m: Any) => m.date === '2026-03-10').map((m: Any) => [m.slot, m.mood])).toEqual([['morning', 2]]);
});

test('9 pm nudge: shown at 21:30 with nothing logged, not at 20:00, gone once a habit is logged', async ({ page }) => {
  await open(page, '/today?couple=1', '2026-03-10T20:00:00');
  await expect(page.locator('.today .hero')).toBeVisible();
  await expect(page.getByTestId('nudge')).toHaveCount(0);
  await open(page, '/today?couple=1', '2026-03-10T21:30:00');
  await expect(page.getByTestId('nudge')).toContainText("You haven't logged anything today. Keneisha is counting on the duo streak.");
  await page.locator('.hl li').first().locator('.minbtn').click();
  await expect(page.getByTestId('nudge')).toHaveCount(0);
});

test('9 pm nudge without a partner', async ({ page }) => {
  await open(page, '/today', '2026-03-10T21:30:00');
  await expect(page.getByTestId('nudge').locator('.t-banner-txt > span:last-child')).toHaveText("You haven't logged anything today.");
});

/* ---------- Settings ---------- */
test('settings has no partner section; couple settings live on Together (linked name, date, unlink sheet)', async ({ page }) => {
  await open(page, '/settings');
  expect(await page.locator('.set-h').allInnerTexts()).not.toContain('Couple settings');
  await expect(page.locator('section.ps')).toHaveCount(0);
  await open(page, '/together?demo=1&couple=1');
  await expect(page.getByTestId('partner-linked')).toContainText('Linked with Keneisha since');
  await expect(page.locator('section.ps')).toContainText('tasks, journal, books and entertainment stay private');
  await page.locator('section.ps').getByRole('button', { name: 'Unlink' }).click();
  const sheet = page.getByRole('dialog', { name: 'Unlink from Keneisha?' });
  await expect(sheet).toContainText('Sharing stops at once');
  // without the cloud the call fails: the error shows in the sheet
  await sheet.getByRole('button', { name: 'Unlink', exact: true }).click();
  await expect(sheet.getByRole('alert')).toContainText('cloud');
  await sheet.getByRole('button', { name: 'Keep linked' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('not linked: Together explains couple mode, no invite code anywhere', async ({ page }) => {
  await open(page, '/together');
  await expect(page.getByTestId('not-linked')).toContainText('no code to enter');
  await expect(page.getByText(/invite code/i)).toHaveCount(0);
});

test('settings: a page switch hides it from the nav, Today and Settings are fixed', async ({ page }, info) => {
  await open(page, '/settings');
  const nav = info.project.name === 'desktop' ? page.locator('.rail nav') : page.locator('.tabbar');
  const link = () => nav.getByRole('link', { name: /^Tasks/ });
  await expect(link()).toBeVisible();
  const sw = page.getByRole('switch', { name: /^Tasks/ });
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await expect(link()).toHaveCount(0);
  const kv = (await readKey(page, STORE)).state.kv.find((k: Any) => k.id === 'ledger-tabs-hidden');
  expect(JSON.parse(kv.value)).toEqual(['/tasks']);
  await expect(page.getByRole('switch', { name: /^Today/ })).toBeDisabled();
  await expect(page.getByRole('switch', { name: /^Settings/ })).toBeDisabled();
  await sw.click();
  await page.mouse.wheel(0, -5000); await page.waitForTimeout(300); // scrolling up brings the bar back
  await expect(link()).toBeVisible();
});

test('settings: starter pack section lists packs (hidden when there are none) and applies one after confirming', async ({ page }) => {
  await open(page, '/settings');
  const sec = page.getByTestId('starter-packs');
  if (!(await sec.count())) { test.info().annotations.push({ type: 'note', description: 'listPacks() is empty: section hidden' }); return; }
  const first = sec.locator('li').first();
  await expect(first.locator('.set-pack-name')).not.toBeEmpty();
  await first.getByRole('button', { name: /^Apply/ }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toContainText('This replaces your habits (the old ones are archived), sets the wake time, the gym program and the tabs.');
  await sheet.getByRole('button', { name: /^Apply / }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.toast')).toBeVisible();
});

/* ---------- theme matrix (phone size) ---------- */
for (const skin of SKINS) for (const mode of MODES) {
  test(`couple matrix · ${skin} · ${mode}`, async ({ page }, info) => {
    const touch = info.project.name !== 'desktop';
    const w = watch(page);
    await page.clock.setFixedTime(new Date('2026-03-10T21:30:00')); // nudge, partner card, cheer banner and mood all on screen
    await visit(page, '/today', skin, mode, 'couple=1');
    await expect(page.getByTestId('couple-tiles')).toBeVisible();
    expectCleanLayout(await layout(page, { touch }), `/today couple ${skin} ${mode}`);
    await noAnim(page);
    const t = (await contrastIssues(page, '.today')).filter((i) => !/hero-tree|emb-|\.section-header/.test(i));
    expect(t, 'today contrast').toEqual([]);
    if (process.env.SHOTS) await shot(page, info, `couple-today-${skin}-${mode}`, true);

    await page.evaluate((k) => localStorage.removeItem(k), COUPLE); // back to an unlinked local account
    await visit(page, '/settings', skin, mode);
    expectCleanLayout(await layout(page, { touch }), `/settings ${skin} ${mode}`);
    await noAnim(page);
    expect(await contrastIssues(page, '.set-tabs'), 'settings contrast').toEqual([]);
    if (process.env.SHOTS) await shot(page, info, `couple-settings-${skin}-${mode}`, true);
    w.stop();
    expect(w.errors, 'console/page errors').toEqual([]);
  });
}
