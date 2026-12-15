import { expect, test } from '@playwright/test';

/**
 * The tactical AI console (`/console.html`, `src/console`) is a dev-server tool and must never ship (AI-PROMPT final
 * review). `npm run test:e2e` has just built `dist/` (playwright.config.ts webServer), so this reads that build.
 */

// tsconfig has `types: []` and no @types/node: node:fs comes through a non-literal dynamic import, typed by the calls
// made here.
interface NodeFs {
  existsSync(path: URL): boolean;
  readdirSync(path: URL, options: { recursive: true }): string[];
  readFileSync(path: URL, encoding: 'utf8'): string;
  statSync(path: URL): { isFile(): boolean };
}
const NODE_FS = 'node:fs';
const nodeFs = async (): Promise<NodeFs> => (await import(/* @vite-ignore */ NODE_FS)) as NodeFs;

const DIST = new URL('../dist/', import.meta.url);
/**
 * A string literal only the console's code has (`WAITING` in src/console/view.ts), which minification keeps. Not the
 * channel name 'wolfsschanze-tactics': the game posts to it too.
 */
const CONSOLE_MARKER = 'waiting for game';

test('dist has no console page and no console code', async ({ request }) => {
  const fs = await nodeFs();
  // The marker is still the console's, and only the console's: otherwise this test would pass for nothing.
  expect(fs.readFileSync(new URL('../src/console/view.ts', import.meta.url), 'utf8')).toContain(`'${CONSOLE_MARKER}'`);
  for (const f of ['../src/game.ts', '../src/main.ts', '../src/render/screens.ts']) {
    expect(fs.readFileSync(new URL(f, import.meta.url), 'utf8')).not.toContain(CONSOLE_MARKER);
  }

  expect(fs.existsSync(new URL('index.html', DIST))).toBe(true);
  expect(fs.existsSync(new URL('console.html', DIST))).toBe(false);

  const files = fs.readdirSync(DIST, { recursive: true }).filter((f) => fs.statSync(new URL(f, DIST)).isFile());
  const text = files.filter((f) => /\.(js|html|css|map|json)$/.test(f));
  // The game's own bundle is there, so the scan below reads a real build.
  expect(text.some((f) => /^assets[\\/]game-.*\.js$/.test(f))).toBe(true);
  for (const f of text) {
    expect(fs.readFileSync(new URL(f, DIST), 'utf8'), `${f} contains console code`).not.toContain(CONSOLE_MARKER);
    expect(f).not.toMatch(/console/i);
  }

  // The preview server has no console page either (it may answer with the game's index.html, never the console's).
  const res = await request.get('/console.html');
  expect(await res.text()).not.toContain('src/console/main.ts');
  expect(await res.text()).not.toContain('Tactical AI');
});
