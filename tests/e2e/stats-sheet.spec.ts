import { test, expect } from '@playwright/test';
import { MODES, SKINS, contrastIssues, expectCleanLayout, layout, shot, visit, watch } from './fixtures';

/** Tap the Today emblem: the stats sheet opens in every skin and mode, with the 3D character (or its fallback) and all four stats. */
for (const skin of SKINS) for (const mode of MODES) {
  test(`stats sheet · ${skin} · ${mode}`, async ({ page }, info) => {
    const w = watch(page);
    await visit(page, '/today', skin, mode);
    await page.getByTestId('hero-emblem').click();
    const sheet = page.getByRole('dialog', { name: 'Your stats' });
    await expect(sheet).toBeVisible();
    for (const s of ['body', 'mind', 'skill', 'discipline']) await expect(sheet.getByTestId(`ss-stat-${s}`)).toBeVisible();
    await expect(sheet).toContainText(/XP to Level \d+/);
    await expect(sheet).toContainText('Balance');
    await page.waitForTimeout(300);
    await page.addStyleTag({ content: '*{animation:none!important;transition:none!important}' });
    const touch = info.project.name !== 'desktop';
    expectCleanLayout({ ...(await layout(page, { touch })), tabbarGap: null }, `stats sheet ${skin} ${mode}`, { clipped: /avatar|av-|canvas|emb-/ , offscreen: /avatar|av-|canvas/ });
    const issues = (await contrastIssues(page, '.sheet')).filter((i) => !/avatar|av-|emb-|canvas/.test(i));
    expect(issues, 'contrast').toEqual([]);
    if (process.env.SHOTS) await shot(page, info, `stats-${skin}-${mode}`);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    w.stop();
    expect(w.errors.filter((e) => !/webgl|WebGL|THREE/.test(e)), 'console/page errors').toEqual([]);
  });
}

test('the sheet links to the full character page', async ({ page }) => {
  await visit(page, '/today', 'canopy', 'dark');
  await page.getByTestId('hero-emblem').click();
  await page.getByRole('link', { name: /Full character/ }).click();
  await expect(page).toHaveURL(/\/character/);
  await expect(page.getByRole('dialog', { name: 'Your stats' })).toHaveCount(0);
});
