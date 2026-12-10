import { test, expect, type Page } from '@playwright/test';
import { MODES, SKINS, contrastIssues, expectCleanLayout, layout, shot, visit, watch } from './fixtures';

/** Her setup: the Rehab-first program picker (Plan tab), the neck routine (Mobility), the beginner ladders (Skills), the must-do switch (Habits),
    and a theme matrix over those screens. applyPack itself is covered by tests/unit/starterPack.test.ts. Run with BASE_URL set to your own server. */
const KEY = 'life-tracker-v1';
const store = (page: Page) => page.evaluate((k) => { window.dispatchEvent(new Event('pagehide')); return JSON.parse(localStorage.getItem(k) ?? '{}').state ?? {}; }, KEY);
const tab = async (page: Page, name: string) => { await page.getByRole('tab', { name, exact: true }).click(); await page.waitForTimeout(600); };
async function useRehab(page: Page) {
  await tab(page, 'Plan');
  const opt = page.getByRole('radio', { name: /Rehab first: beginner \(draft\)/ });
  if ((await opt.getAttribute('aria-checked')) !== 'true') {
    page.once('dialog', (d) => d.accept());
    await opt.click();
  }
  await expect(opt).toHaveAttribute('aria-checked', 'true');
}

test.describe('rehab-first setup', () => {
  test('Plan A switches to the rehab program, shows the draft note, and Log follows it', async ({ page }, info) => {
    const w = watch(page);
    await page.clock.setFixedTime(new Date('2026-12-10T10:00:00'));
    await page.goto('/gym?skin=canopy&mode=dark');
    await tab(page, 'Plan');
    await expect(page.getByRole('radio', { name: /Strength and skills \(7-day\)/ })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByText('Draft: final version after her answers.')).toHaveCount(0);
    // cancelling the confirmation changes nothing
    page.once('dialog', (d) => d.dismiss());
    await page.getByRole('radio', { name: /Rehab first/ }).click();
    await expect(page.getByRole('radio', { name: /Strength and skills/ })).toHaveAttribute('aria-checked', 'true');
    await useRehab(page);
    await expect(page.getByText('Draft: final version after her answers.')).toBeVisible();
    await expect(page.locator('.cy-list .cy-name')).toHaveText([/^Legs and core/, /^Upper back and push/, /^Full body and pull/, /^Rehab and mobility day/]);
    await page.locator('.cy-h', { hasText: 'Legs and core' }).click();
    await expect(page.locator('.cy-blurb')).toContainText('Stop if the tingling gets worse or spreads; go back one step.');
    await expect(page.locator('.cy-ex-name').first()).toHaveText('Chin tucks');
    await shot(page, info, 'starter-plan-rehab');
    const s = await store(page);
    const plan = JSON.parse(s.kv.find((k: { id: string }) => k.id === 'ledger-gym-plan').value);
    expect(plan.sessions.map((x: { id: string }) => x.id)).toEqual(['r1', 'r2', 'r3', 'r4']);
    expect(s.kv.find((k: { id: string }) => k.id === 'ledger-gym-start').value).toBe('2026-12-10');
    // Log: today's session is the first rehab workout
    await tab(page, 'Log');
    await expect(page.locator('.gym-hero-title')).toHaveText('Legs and core');
    // the mobility day runs the neck routine
    await page.getByRole('button', { name: 'Pick a different session' }).click();
    await page.locator('.rot-opt', { hasText: 'Rehab and mobility day' }).click();
    await expect(page.locator('.gym-hero-title')).toHaveText('Rehab and mobility day');
    await expect(page.getByText('Chin tucks').first()).toBeVisible();
    await expect(page.getByText('Nerve glides (sliders)').first()).toBeVisible();
    // survives a reload, and switching back works
    await page.reload();
    await useRehab(page);
    page.once('dialog', (d) => d.accept());
    await page.getByRole('radio', { name: /Strength and skills/ }).click();
    await expect(page.getByText('Draft: final version after her answers.')).toHaveCount(0);
    await expect(page.locator('.cy-list .cy-name').first()).toHaveText(/^Push/);
    expect(w.errors).toEqual([]);
  });

  test('Mobility shows the neck routine (open by default on the rehab program)', async ({ page }, info) => {
    const w = watch(page);
    await page.goto('/gym?skin=canopy&mode=dark');
    await useRehab(page);
    await tab(page, 'Mobility');
    const neck = page.locator('.mob', { hasText: 'Neck and upper-back rehab' });
    await expect(neck).toBeVisible();
    await expect(page.locator('.mob').first()).toContainText('Neck and upper-back rehab');
    await expect(neck.locator('.mob-head')).toHaveAttribute('aria-expanded', 'true');
    await expect(neck.locator('.mob-title')).toHaveCount(10);
    await expect(neck).toContainText('tilting the head TOWARD that arm');
    await expect(neck.locator('.mob-blurb')).toContainText('worse or spread');
    await shot(page, info, 'starter-mobility-neck');
    expect(w.errors).toEqual([]);
  });

  test('Skills lists the two beginner ladders first', async ({ page }, info) => {
    const w = watch(page);
    await page.goto('/gym?skin=canopy&mode=dark');
    await tab(page, 'Skills');
    await expect(page.locator('.skill-name').nth(0)).toHaveText('First push-up');
    await expect(page.locator('.skill-name').nth(1)).toHaveText('First pull-up');
    const pull = page.locator('.skill', { hasText: 'First pull-up' });
    await expect(pull.locator('.skill-step')).toHaveCount(8);
    await expect(pull.locator('.skill-note')).toContainText('tingling');
    await expect(page.locator('.skill', { hasText: 'First push-up' }).locator('.skill-step')).toHaveCount(7);
    await shot(page, info, 'starter-skills');
    expect(w.errors).toEqual([]);
  });

  test('the must-do switch saves, shows a tag and survives a reload', async ({ page }, info) => {
    const w = watch(page);
    await page.goto('/habits?skin=canopy&mode=dark');
    const name = page.locator('.hb-row .name').first();
    const habitName = (await name.innerText()).trim();
    await name.click();
    const sw = page.getByRole('switch', { name: 'Must-do' });
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByText('Needed for a good day in couple mode')).toBeVisible();
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await shot(page, info, 'starter-habit-sheet');
    await page.getByRole('button', { name: 'Save' }).click();
    const row = page.locator('.hb-row', { hasText: habitName });
    await expect(row.locator('.hb-must-tag')).toHaveText('must-do');
    await page.reload();
    await expect(page.locator('.hb-row', { hasText: habitName }).locator('.hb-must-tag')).toBeVisible();
    const s = await store(page);
    expect(s.habits.find((h: { name: string }) => h.name === habitName).mustDo).toBe(true);
    await shot(page, info, 'starter-habits');
    // and off again
    await page.locator('.hb-row .name', { hasText: habitName }).click();
    await page.getByRole('switch', { name: 'Must-do' }).click();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.hb-row', { hasText: habitName }).locator('.hb-must-tag')).toHaveCount(0);
    expect((await store(page)).habits.find((h: { name: string }) => h.name === habitName).mustDo).toBeUndefined();
    expect(w.errors).toEqual([]);
  });
});

/** Theme matrix: 13 skins x 2 modes over the screens this work touched. Narrow with SKINS=, MODES=. */
const CASES = ['Plan', 'Mobility', 'Skills', 'habits'] as const;
for (const c of CASES) for (const skin of SKINS) for (const mode of MODES) {
  test(`matrix ${c} · ${skin} · ${mode}`, async ({ page }, info) => {
    const w = watch(page);
    await visit(page, c === 'habits' ? '/habits' : '/gym', skin, mode);
    if (c === 'habits') {
      // one must-do habit in the list, then the sheet with the switch on
      await page.locator('.hb-row .name').first().click();
      await page.getByRole('switch', { name: 'Must-do' }).click();
      await page.getByRole('button', { name: 'Save' }).click();
      await expect(page.locator('.hb-must-tag').first()).toBeVisible();
      await page.waitForTimeout(400);
    } else {
      await useRehab(page);
      if (c !== 'Plan') await tab(page, c);
    }
    await expect(page.locator('.main')).toBeVisible();
    expectCleanLayout(await layout(page, { touch: info.project.name !== 'desktop' }), `${c} ${skin} ${mode}`);
    expect(await contrastIssues(page, '.main'), 'contrast').toEqual([]);
    if (c === 'habits') {
      await page.locator('.hb-row .name').first().click();
      await expect(page.getByRole('switch', { name: 'Must-do' })).toHaveAttribute('aria-checked', 'true');
      await page.waitForTimeout(400);
      expect(await contrastIssues(page, '.hb-must'), 'contrast (sheet)').toEqual([]);
    }
    if (process.env.SHOTS) await shot(page, info, `starter-${c}-${skin}-${mode}`, true);
    w.stop();
    expect(w.errors.filter((e) => !/compute-pressure/.test(e)), 'console/page errors').toEqual([]);
  });
}
