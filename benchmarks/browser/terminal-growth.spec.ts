import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { arch, cpus, platform } from 'node:os';

// Terminal sizes to compare. 10,000 is the most output a checkpoint accepts (session-store.ts).
const LINES = [100, 1000, 5000, 10000];
// Even, so the alternating keystroke values never repeat the previous one (a repeat fires no onChange).
const WARMUP = 4;
const SAMPLES = 20;
const KEY = 'git-learning:v1:session:free';
// CPU_THROTTLE=4 approximates a slower phone or laptop through Chromium's CPU throttling.
const THROTTLE = Number(process.env.CPU_THROTTLE ?? 1);

function stats(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (quantile: number) => sorted[Math.min(sorted.length - 1, Math.floor(quantile * sorted.length))];
  const round = (value: number) => Math.round(value * 10) / 10;
  return { median: round(at(0.5)), p95: round(at(0.95)), min: round(sorted[0]), max: round(sorted.at(-1)!) };
}

/** Builds a free-practice checkpoint with `lines` terminal lines and a matching history, from a real saved one. */
function grown(base: Record<string, unknown>, lines: number) {
  const commands = Array.from({ length: 50 }, (_, index) => index % 5 === 0 ? 'git status' : `echo "note ${index}" > notes-${index}.txt`);
  return {
    ...base,
    output: Array.from({ length: lines }, (_, index) => index % 2 ? { type: 'success', content: `notes-${index % 50}.txt\nREADME.md` } : { type: 'command', content: `$ ${commands[(index / 2) % 50]}` }),
    history: Array.from({ length: Math.floor(lines / 2) }, (_, index) => commands[index % 50]),
  };
}

// Runs inside the page. `sync` is the main-thread work up to React's commit, measured to the millisecond;
// `visible` waits for the next frame as well, so it is quantised to the display's frame interval.
const measureCommand = (command: string) => (async (value: string) => {
  const frame = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
  const input = document.querySelector<HTMLInputElement>('input[aria-label="演習コマンド"]')!;
  const lines = document.querySelector('[aria-label="端末出力"] > div')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await frame();
  const viewport = document.querySelector('[aria-label="端末出力"]')!;
  // Following the new output scrolls the terminal; its scroll handler re-renders the log in a later task.
  let scrolledAt = 0;
  viewport.addEventListener('scroll', () => { scrolledAt = performance.now(); }, { once: true });
  const before = lines.children.length;
  const start = performance.now();
  input.form!.requestSubmit();
  // React commits a submit's state updates in a microtask, so let those run before reading the clock.
  for (let turn = 0; turn < 3; turn++) await new Promise<void>(resolve => queueMicrotask(resolve));
  const sync = performance.now() - start;
  while (lines.children.length <= before) await new Promise(resolve => requestAnimationFrame(resolve));
  await frame();
  const visible = performance.now() - start;
  while (!scrolledAt) await new Promise(resolve => requestAnimationFrame(resolve));
  // React's scheduler runs the scroll update in a MessageChannel task queued before ours.
  for (let turn = 0; turn < 2; turn++) await new Promise<void>(resolve => { const channel = new MessageChannel(); channel.port1.onmessage = () => resolve(); channel.port2.postMessage(0); });
  return { sync, visible, scroll: performance.now() - scrolledAt };
})(command);

const measureKeystroke = (value: string) => (async (next: string) => {
  const frame = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
  const input = document.querySelector<HTMLInputElement>('input[aria-label="演習コマンド"]')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, next);
  const start = performance.now();
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const sync = performance.now() - start;
  await frame();
  return { sync, visible: performance.now() - start };
})(value);

type Sample = { sync: number; visible: number; scroll?: number };
async function sample(run: (index: number) => Promise<Sample>) {
  for (let index = 0; index < WARMUP; index++) await run(index);
  const values: Sample[] = [];
  for (let index = 0; index < SAMPLES; index++) values.push(await run(index));
  const scroll = values.flatMap(value => value.scroll === undefined ? [] : [value.scroll]);
  return { sync: stats(values.map(value => value.sync)), visible: stats(values.map(value => value.visible)), ...(scroll.length ? { scroll: stats(scroll) } : {}) };
}

const openTransfer = (page: Page) => page.getByText('途中状態・バックアップ', { exact: true }).click();

test('terminal growth: command and typing latency, DOM size, heap and checkpoint size', async ({ page, browser }) => {
  test.setTimeout(30 * 60_000);
  if (THROTTLE > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  await page.goto('/game?lesson=free');
  const input = page.getByRole('textbox', { name: '演習コマンド' });
  for (const command of ['git init', 'echo "hello" > README.md', 'git status']) { await input.fill(command); await input.press('Enter'); }
  await openTransfer(page);
  await page.getByRole('button', { name: '現在の途中状態を保存', exact: true }).click();
  const base = JSON.parse((await page.evaluate(key => localStorage.getItem(key), KEY))!);

  const results = [];
  for (const lines of LINES) {
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [KEY, JSON.stringify(grown(base, lines))]);
    await page.reload();
    await openTransfer(page);
    const resumeStart = Date.now();
    await page.getByRole('button', { name: '保存した途中状態を再開', exact: true }).click();
    const terminal = page.locator('[aria-label="端末出力"] > div > div');
    await expect(terminal).toHaveCount(lines, { timeout: 120_000 });
    const resumeMs = Date.now() - resumeStart;

    const command = await sample(() => page.evaluate(measureCommand, 'git status'));
    const keystroke = await sample(index => page.evaluate(measureKeystroke, index % 2 ? 'git' : 'gi'));
    const domNodes = await page.evaluate(() => document.getElementsByTagName('*').length);
    const heapBytes = await page.evaluate(() => {
      (window as unknown as { gc?: () => void }).gc?.();
      return (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null;
    });

    // Saving a checkpoint serialises, re-parses and validates the whole output and history.
    const saveButton = page.getByRole('button', { name: '現在の途中状態を保存', exact: true });
    const notice = saveButton.locator('..').getByRole('status');
    const previous = await notice.textContent();
    const saveStart = Date.now();
    await saveButton.click();
    await expect(notice).not.toHaveText(previous ?? '', { timeout: 60_000 });
    const saveMessage = await notice.textContent();
    const saved = saveMessage === '現在の途中状態を保存しました。';
    const saveMs = Date.now() - saveStart;
    // A failed save leaves the injected record in place, so its size says nothing about what was saved.
    const checkpointBytes = saved ? await page.evaluate(key => new Blob([localStorage.getItem(key) ?? '']).size, KEY) : null;

    const row = { lines: lines + 2 * (WARMUP + SAMPLES), resumeMs, command, keystroke, domNodes, heapBytes, saved, saveMessage, saveMs, checkpointBytes };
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
  writeFileSync(`benchmark-results/browser-terminal${THROTTLE > 1 ? `-cpu${THROTTLE}x` : ''}.json`, JSON.stringify({ environment, results }, null, 2) + '\n');
});
