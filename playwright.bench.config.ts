import { defineConfig } from '@playwright/test';

// Browser measurements are opt-in (npm run bench:browser) and never part of CI or npm test.
export default defineConfig({
  testDir: './benchmarks/browser',
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3112',
    reducedMotion: 'reduce',
    browserName: 'chromium',
    viewport: { width: 1440, height: 1000 },
    // window.gc() lets heap readings start from the same collected state; precise info stops 10 MB bucketing.
    launchOptions: { args: ['--js-flags=--expose-gc', '--enable-precise-memory-info'] },
  },
  webServer: {
    command: 'npm run start -- --hostname 127.0.0.1 --port 3112',
    url: 'http://127.0.0.1:3112',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
