import { test, expect, type Locator, type Page } from '@playwright/test';

// Automated counterparts of the manual device checks M01–M06 (docs/manual_device_checks.md).
// They emulate the device conditions in the browser; they do not replace a real IME, keyboard or screen reader.

async function choose(page: Page, title: string) {
  await page.getByLabel('学習コース').selectOption('all');
  await page.getByLabel('演習を検索').fill(title);
  await page.getByRole('button', { name: new RegExp(title) }).click();
}
async function run(page: Page, command: string) {
  const input = page.getByRole('textbox', { name: '演習コマンド' });
  await input.fill(command); await input.press('Enter');
}
const commandInput = (page: Page) => page.getByRole('textbox', { name: '演習コマンド' });
const terminal = (page: Page) => page.getByRole('region', { name: '端末出力' });
// The visually hidden live region the page uses for short announcements.
const announcer = (page: Page) => page.locator('div[role="status"][aria-live="polite"][aria-atomic="true"]');

async function expectInViewport(page: Page, locator: Locator) {
  const box = (await locator.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.y, 'top inside the viewport').toBeGreaterThanOrEqual(-1);
  expect(box.y + box.height, 'bottom inside the viewport').toBeLessThanOrEqual(viewport.height + 1);
  expect(box.x + box.width, 'right edge inside the viewport').toBeLessThanOrEqual(viewport.width + 1);
}
const noPageOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
/** Visible buttons, links and summaries whose label is cut off by their own box. */
const clippedControls = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button, a, summary')]
  // Visually hidden elements (a skip link until focused) are 1px wide on purpose.
  .filter(element => element.offsetParent !== null && element.clientWidth > 1 && element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflow !== 'visible')
  .map(element => element.textContent?.trim() || element.getAttribute('aria-label') || element.tagName));

test.beforeEach(async ({ page }) => {
  page.on('pageerror', error => { throw error; });
});

test('M01 IME: confirming a conversion with Enter neither runs nor completes; a separate Enter runs once', async ({ page, browserName }) => {
  // Input.imeSetComposition drives a real composition through Chromium's input pipeline, unlike synthetic DOM events.
  test.skip(browserName !== 'chromium', 'IME composition is driven through the Chromium DevTools protocol');
  const cdp = await page.context().newCDPSession(page);
  await page.goto('/game'); await choose(page, 'Level 1-5');
  const input = commandInput(page);
  // An Enter that would produce a character, so an unguarded key press submits the form.
  const enter = (keyCode: number) => cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
  for (let attempt = 0; attempt < 3; attempt++) {
    await input.click();
    await input.fill('git commit -m "');
    // Chrome and Windows order: Enter arrives while the composition is still open, then the text is committed.
    await cdp.send('Input.imeSetComposition', { text: 'さいしょの', selectionStart: 5, selectionEnd: 5 });
    await enter(13);
    await cdp.send('Input.insertText', { text: '最初の' });
    // Safari order: the composition ends first, then Enter follows with keyCode 229.
    await cdp.send('Input.imeSetComposition', { text: 'きろく', selectionStart: 3, selectionEnd: 3 });
    await cdp.send('Input.insertText', { text: '記録' });
    await enter(229);
    await expect(input).toHaveValue('git commit -m "最初の記録');
    await expect(terminal(page)).not.toContainText('$ git commit');
    await expect(page.getByText('演習を達成しました！', { exact: true })).toHaveCount(0);
    await input.press('End'); await page.keyboard.type('"');
    await input.press('Enter');
    await expect(page.getByText('演習を達成しました！', { exact: true })).toBeVisible();
    await expect(terminal(page).getByText('$ git commit -m "最初の記録"', { exact: true })).toHaveCount(1);
    await page.getByRole('button', { name: '現在の演習を最初からやり直す' }).click();
  }
});

test('M02 soft keyboard: with the viewport shrunk as by a keyboard, and after rotating, the input and results stay reachable', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.use.isMobile, 'Phone layouts only');
  const { width, height } = page.viewportSize()!;
  await page.goto('/game'); await choose(page, 'Level 1-3');
  const input = commandInput(page);
  // Portrait and then landscape, each with roughly the lower half taken by a keyboard.
  for (const size of [{ width, height: Math.round(height * 0.55) }, { width: height, height: Math.round(width * 0.5) }]) {
    await page.setViewportSize(size);
    // Tapping the field again: browsers scroll the focused field into view when the keyboard opens.
    await input.blur(); await input.focus();
    await expectInViewport(page, input);
    await input.fill('git status'); await input.press('Enter');
    await expect(terminal(page)).toContainText('On branch main');
    // The page must not jump away from the field the user is typing in.
    await expectInViewport(page, input);
    await expect(input).toBeFocused();
    const latest = terminal(page).getByText('On branch main').last();
    await latest.scrollIntoViewIfNeeded();
    await expectInViewport(page, latest);
    expect(await noPageOverflow(page)).toBe(true);
  }
  // Keyboard closed again.
  await page.setViewportSize({ width, height });
  await input.blur(); await input.focus();
  await expectInViewport(page, input);
});

test('M03 screen reader: results are announced briefly, a repeated failure is announced again, and the terminal is not read aloud', async ({ page }) => {
  await page.goto('/game'); await choose(page, 'Level 1-5');
  const live = announcer(page);
  await expect(live).toHaveCount(1);
  await live.evaluate(element => {
    const log: string[] = [];
    Object.defineProperty(window, 'announcements', { value: log });
    new MutationObserver(() => log.push(element.textContent ?? '')).observe(element, { childList: true, subtree: true, characterData: true });
  });
  await run(page, 'git commit -m "First commit"');
  await expect(live).toHaveText('Level 1-5: 最初のコミット の達成条件を満たしました。完了記録を保存しました。');
  await run(page, 'git status --not-a-real-option');
  await expect.poll(() => page.evaluate(() => (window as unknown as { announcements: string[] }).announcements.length)).toBe(2);
  await run(page, 'git status --not-a-real-option');
  await expect.poll(() => page.evaluate(() => (window as unknown as { announcements: string[] }).announcements.length)).toBe(3);
  const announcements = await page.evaluate(() => (window as unknown as { announcements: string[] }).announcements);
  expect(announcements.slice(1).every(text => text.startsWith('コマンドが失敗しました。'))).toBe(true);
  expect(Math.max(...announcements.map(text => text.length))).toBeLessThanOrEqual(200);
  // Neither the terminal nor anything around or inside it is a live region, so its output is read only on request.
  const terminalIsLive = await terminal(page).evaluate(element => {
    const live = (node: Element) => (node.getAttribute('aria-live') ?? 'off') !== 'off' || ['log', 'status', 'alert', 'marquee', 'timer'].includes(node.getAttribute('role') ?? '');
    for (let node: Element | null = element; node; node = node.parentElement) if (live(node)) return true;
    return [...element.querySelectorAll('*')].some(live);
  });
  expect(terminalIsLive).toBe(false);
  await expect(commandInput(page)).toBeFocused();
});

test('M04 save failure: completion and the failed save are told apart, a retry recovers, and reload restores completion', async ({ page }) => {
  await page.goto('/game'); await choose(page, 'Level 1-5');
  // The manual procedure's injection: refuse writes of the app's keys only.
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (String(key).startsWith('git-learning:')) throw new DOMException('manual save failure', 'QuotaExceededError');
      return original.call(this, key, value);
    };
    Object.defineProperty(window, 'restoreWrites', { value: () => { Storage.prototype.setItem = original; } });
  });
  await run(page, 'git commit -m "First commit"');
  await expect(page.getByText('演習を達成しました！', { exact: true })).toBeVisible();
  await expect(announcer(page)).toHaveText('Level 1-5: 最初のコミット の達成条件を満たしました。完了記録の保存は失敗しました。');
  const alert = page.getByRole('main').getByRole('alert');
  await expect(alert).toBeVisible();
  await page.evaluate(() => (window as unknown as { restoreWrites: () => void }).restoreWrites());
  await page.getByRole('button', { name: '保存を再試行' }).focus();
  await page.keyboard.press('Enter');
  await expect(alert).toHaveCount(0);
  await expect(announcer(page)).toHaveText('保存を再試行しました。');
  await page.reload();
  await expect(page.getByRole('button', { name: /Level 1-5/ })).toContainText('完了済み');
});

test('M05 keyboard: cancelling a deletion and choosing a recovery candidate return to the command without running anything', async ({ page }) => {
  await page.goto('/game'); await choose(page, 'Level 1-3'); await run(page, 'git status');
  const input = commandInput(page);
  await page.getByText('保存と再開', { exact: true }).focus(); await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'この演習の保存記録を削除' }).focus(); await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'キャンセル', exact: true }).focus(); await page.keyboard.press('Enter');
  await expect(input).toBeFocused();
  await expect(page.getByRole('button', { name: /Level 1-3/ })).toContainText('完了済み');

  await choose(page, 'rebaseを中断して元へ戻す');
  await run(page, 'git rebase main');
  const guide = page.getByRole('region', { name: '操作中の状態' });
  await expect(guide).toContainText('rebase 中');
  await guide.getByRole('button', { name: 'git rebase --abort', exact: true }).focus(); await page.keyboard.press('Enter');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('git rebase --abort');
  await expect(guide).toContainText('rebase 中');
  await page.keyboard.press('Enter');
  await expect(guide).toHaveCount(0);
});

test.describe('M06 page zoom 200%', () => {
  // A 1440×1000 window zoomed to 200% lays the page out in 720×500 CSS pixels at two device pixels each.
  test.use({ viewport: { width: 720, height: 500 }, deviceScaleFactor: 2 });

  test('search, hint, command, save warning and preview stay reachable without page overflow or cut-off labels', async ({ page }, testInfo) => {
    test.skip(!['desktop', 'firefox'].includes(testInfo.project.name), 'Desktop windows only');
    await page.goto('/game');
    await choose(page, 'Level 1-5');
    await page.getByRole('button', { name: 'ヒント 1: 考え方を開く' }).click();
    await expect(page.getByRole('heading', { name: '1. 考え方' })).toBeVisible();
    await page.evaluate(() => {
      Storage.prototype.setItem = function () { throw new DOMException('manual save failure', 'QuotaExceededError'); };
    });
    await run(page, 'git commit -m "First commit"');
    const alert = page.getByRole('main').getByRole('alert');
    await expect(alert).toBeVisible();
    await page.getByRole('button', { name: 'README.mdを開く' }).click();
    const close = page.getByRole('button', { name: 'プレビューを閉じる' });
    for (const target of [page.getByLabel('演習を検索'), page.getByRole('heading', { name: '1. 考え方' }), commandInput(page), alert, page.getByRole('button', { name: '保存を再試行' }), close]) {
      await target.scrollIntoViewIfNeeded();
      await expectInViewport(page, target);
    }
    expect(await noPageOverflow(page)).toBe(true);
    expect(await clippedControls(page)).toEqual([]);
    await close.click();
    await expect(close).toHaveCount(0);
  });
});
