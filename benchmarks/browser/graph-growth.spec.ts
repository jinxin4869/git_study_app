import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { arch, cpus, platform } from 'node:os';

// Commit counts to compare; trees stay small so the checkpoint fits its 5 MB limit at 1,000 commits.
const COMMITS = [100, 500, 1000];
const WARMUP = 4;
const SAMPLES = 20;
const KEY = 'git-learning:v1:session:free';
const THROTTLE = Number(process.env.CPU_THROTTLE ?? 1);

function stats(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (quantile: number) => sorted[Math.min(sorted.length - 1, Math.floor(quantile * sorted.length))];
  const round = (value: number) => Math.round(value * 10) / 10;
  return { median: round(at(0.5)), p95: round(at(0.95)), min: round(sorted[0]), max: round(sorted.at(-1)!) };
}

/** A linear main with a side branch every ten commits, merged back, like the Node benchmark's fixture. */
function history(base: Record<string, unknown>, count: number) {
  const commits: Record<string, unknown> = {};
  const branches: Record<string, string> = {};
  let previous: string | null = null;
  for (let index = 0; index < count; index++) {
    const id = `c${index}`;
    // Every tenth step: a topic commit off main (…8), then a merge of it back into main (…9).
    const parents = previous === null ? [] : index % 10 === 9 ? [previous, `c${index - 1}`] : [previous];
    commits[id] = { id, message: `Commit ${index}`, parents, timestamp: index, author: 'Bench', changes: [], tree: { 'app.ts': `v${index}`, 'README.md': 'docs' } };
    if (index % 10 === 8) branches[`topic-${index}`] = id;
    if (index % 10 !== 8) previous = id;
  }
  const tip = previous!;
  const state = base.state as Record<string, unknown>;
  return { ...base, output: [], history: [], state: { ...state, commits, branches: { ...branches, main: tip }, HEAD: { type: 'branch', value: 'main' }, index: {}, workingDirectory: { 'app.ts': `v${Number(tip.slice(1))}`, 'README.md': 'docs' }, detachedHead: false, reflog: [] } };
}

// In the page: main-thread time until React commits after a command or a click (see terminal-growth.spec.ts).
const measureCommand = (command: string) => (async (value: string) => {
  const input = document.querySelector<HTMLInputElement>('input[aria-label="演習コマンド"]')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
  const start = performance.now();
  input.form!.requestSubmit();
  for (let turn = 0; turn < 3; turn++) await new Promise<void>(resolve => queueMicrotask(resolve));
  return performance.now() - start;
})(command);
const measureZoom = (label: string) => (async (name: string) => {
  const button = document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
  const start = performance.now();
  button.click();
  for (let turn = 0; turn < 3; turn++) await new Promise<void>(resolve => queueMicrotask(resolve));
  return performance.now() - start;
})(label);

async function sample(run: (index: number) => Promise<number>) {
  for (let index = 0; index < WARMUP; index++) await run(index);
  const values: number[] = [];
  for (let index = 0; index < SAMPLES; index++) values.push(await run(index));
  return stats(values);
}
const openTransfer = (page: Page) => page.getByText('途中状態・バックアップ', { exact: true }).click();

test('graph growth: render, commands and zoom against the number of commits', async ({ page, browser }) => {
  test.setTimeout(30 * 60_000);
  if (THROTTLE > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  await page.goto('/game?lesson=free');
  const input = page.getByRole('textbox', { name: '演習コマンド' });
  for (const command of ['git init', 'echo "hello" > README.md']) { await input.fill(command); await input.press('Enter'); }
  await openTransfer(page);
  await page.getByRole('button', { name: '現在の途中状態を保存', exact: true }).click();
  const base = JSON.parse((await page.evaluate(key => localStorage.getItem(key), KEY))!);

  const results = [];
  for (const commits of COMMITS) {
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [KEY, JSON.stringify(history(base, commits))]);
    await page.reload();
    await openTransfer(page);
    const resumeStart = Date.now();
    await page.getByRole('button', { name: '保存した途中状態を再開', exact: true }).click();
    await expect(page.locator('svg[aria-label="コミットの親子とブランチの位置"] circle')).toHaveCount(commits, { timeout: 120_000 });
    const renderMs = Date.now() - resumeStart;

    const readOnly = await sample(() => page.evaluate(measureCommand, 'git status'));
    const changing = await sample(index => page.evaluate(measureCommand, index % 2 ? 'git branch -D bench-tmp' : 'git branch bench-tmp'));
    const zoom = await sample(index => page.evaluate(measureZoom, index % 2 ? 'グラフを拡大' : 'グラフを縮小'));
    const domNodes = await page.evaluate(() => document.getElementsByTagName('*').length);
    const heapBytes = await page.evaluate(() => {
      (window as unknown as { gc?: () => void }).gc?.();
      return (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null;
    });
    const row = { commits, renderMs, readOnly, changing, zoom, domNodes, heapBytes };
    results.push(row);
    console.log(JSON.stringify(row));
  }

  const environment = {
    measuredAt: new Date().toISOString(),
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    browser: `chromium ${browser.version()}`, viewport: '1440x1000', build: 'next build && next start',
    os: `${platform()} ${arch()}`, cpu: cpus()[0]?.model ?? 'unknown', node: process.version,
    warmup: WARMUP, samples: SAMPLES, cpuThrottle: THROTTLE,
  };
  mkdirSync('benchmark-results', { recursive: true });
  writeFileSync(`benchmark-results/browser-graph${THROTTLE > 1 ? `-cpu${THROTTLE}x` : ''}.json`, JSON.stringify({ environment, results }, null, 2) + '\n');
});
