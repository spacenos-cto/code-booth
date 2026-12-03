import { expect, test, type Page } from '@playwright/test';

/**
 * The booth must pass its own screen-free check in a real browser:
 * keyboard only, no mouse, every stop named. `?quick` makes speech instant so the run is fast.
 */

const INTERACTIVE = new Set(['button', 'link', 'textbox', 'checkbox', 'combobox', 'switch', 'tab']);

async function tabStops(page: Page, max = 40) {
  const stops: { tag: string; name: string }[] = [];
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    const s = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const labelled = el.getAttribute('aria-labelledby');
      const byId = labelled ? labelled.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ') : '';
      const lab = el.id ? document.querySelector(`label[for="${el.id}"]`)?.textContent ?? '' : '';
      const name = (el.getAttribute('aria-label') || byId || lab || el.textContent || '').trim();
      return { tag: el.tagName.toLowerCase() + (el.dataset.key ? `[${el.dataset.key}]` : el.id ? `#${el.id}` : ''), name };
    });
    if (!s) break;
    if (stops.some((x) => x.tag === s.tag && x.name === s.name)) break; // wrapped around
    stops.push(s);
  }
  return stops;
}

test('every keyboard stop on the booth has a name, and all 12 keys are reachable', async ({ page }) => {
  await page.goto('/?quick');
  const stops = await tabStops(page);
  const unnamed = stops.filter((s) => !s.name);
  expect(unnamed, `unnamed stops: ${JSON.stringify(unnamed)}`).toEqual([]);
  const keys = stops.filter((s) => s.tag.startsWith('button[')).map((s) => s.tag);
  expect(keys).toHaveLength(12);
});

test('accessibility tree has no unnamed controls', async ({ page }) => {
  await page.goto('/?quick');
  const snap = await page.locator('body').ariaSnapshot();
  const bad = snap.split('\n').filter((l) => {
    const m = l.trim().match(/^- (\w+)(?:\s+"([^"]*)")?/);
    return m && INTERACTIVE.has(m[1]) && !m[2];
  });
  expect(bad).toEqual([]);
});

test('keyboard only: lift, speak the rule, lock it, Kiro builds, passes without a screen', async ({ page }) => {
  await page.goto('/?quick');
  const state = page.locator('#state');
  await page.keyboard.press('5'); // any key lifts the receiver
  await expect(state).toHaveText('On the line.');
  await page.keyboard.press('8'); // no mic in headless Chrome: the demo line uses its sample rule
  await expect(state).toContainText('Press 1 to lock', { timeout: 20_000 });
  await page.keyboard.press('1');
  await expect(page.locator('#rules li')).toHaveCount(1);
  await expect(page.locator('#rules')).toContainText('When you press 2, it repeats the last answer.');
  await page.keyboard.press('3');
  await expect(state).toHaveText('Done. Works without a screen.', { timeout: 45_000 });
  const checks = page.locator('#checks li');
  await expect(checks.filter({ hasText: 'pressing 2 did nothing' })).toHaveCount(1);
  await expect(checks.filter({ hasText: 'button with no name' })).toHaveCount(1);
  await expect(checks.filter({ hasText: 'all named and reachable' })).toHaveCount(1);
  await page.keyboard.press('Escape'); // hang up = save + wipe
  await expect(state).toHaveText(/Lift the receiver/, { timeout: 15_000 });
  await expect(page.locator('#rules li.empty')).toHaveCount(1);
});
