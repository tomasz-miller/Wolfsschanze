import { defineConfig, devices } from '@playwright/test';

// tsconfig has `types: []` and the repo has no @types/node, so `process` is read through a narrow cast (as in
// tests/render/perf.test.ts) rather than declared.
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
const URL = 'http://localhost:4173';

/**
 * `npm run test:e2e`: builds, serves `dist` on :4173 with `vite preview` and runs every spec in e2e/ (the smoke test, and
 * that dist has no console) in Chromium only.
 */
export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: URL },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: URL,
    reuseExistingServer: !env?.CI,
  },
});
