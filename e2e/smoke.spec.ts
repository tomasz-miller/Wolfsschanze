import { expect, test, type Page } from '@playwright/test';

/** Framebuffer size (src/render/framebuffer.ts) and the view rows above the HUD bar (src/render/hud.ts, HUD_H 24). */
const W = 320;
const H = 184;
const VIEW_H = 160;

/** What the test reads from the view rows (0..159) of the canvas. */
interface Frame {
  /** Distinct RGB colours in the view rows. */
  distinct: number;
  /** Fraction of view pixels with any channel above NON_BLACK_LEVEL. */
  nonBlack: number;
  /** FNV-1a of the view rows' RGB bytes, to tell two still frames apart. */
  hash: number;
}

const NON_BLACK_LEVEL = 8;

/**
 * Screen criterion, from the pixels alone (no test hook in the game). Title and intro clear the frame to SCREEN_BG and
 * draw flat text: measured 6 and 2 distinct colours. The lit, dithered world at the level 1 start: 57 to 58, with about
 * 97% of the view non-black. Both screens are fully non-black (SCREEN_BG is a dark steel, not black), so the colour
 * count tells them apart and the non-black fraction catches a blank or unlit canvas.
 */
const WORLD_MIN_DISTINCT = 24;
const WORLD_MIN_NON_BLACK = 0.5;
/** How long a live frame may take to change its view rows; it changes within about 100 ms (see the stay below). */
const LIVE_TIMEOUT_MS = 2000;
const isWorld = (f: Frame): boolean => f.distinct >= WORLD_MIN_DISTINCT && f.nonBlack >= WORLD_MIN_NON_BLACK;

async function readFrame(page: Page): Promise<Frame> {
  return page.evaluate(
    ({ w, viewH, level }) => {
      const canvas = document.getElementById('game') as HTMLCanvasElement;
      const data = canvas.getContext('2d')!.getImageData(0, 0, w, viewH).data;
      const colours = new Set<number>();
      let lit = 0;
      let hash = 0x811c9dc5;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i]!;
        const g = data[i + 1]!;
        const b = data[i + 2]!;
        colours.add((r << 16) | (g << 8) | b);
        if (r > level || g > level || b > level) lit++;
        hash = Math.imul(hash ^ r, 0x01000193);
        hash = Math.imul(hash ^ g, 0x01000193);
        hash = Math.imul(hash ^ b, 0x01000193);
      }
      return { distinct: colours.size, nonBlack: lit / (w * viewH), hash: hash >>> 0 };
    },
    { w: W, viewH: VIEW_H, level: NON_BLACK_LEVEL },
  );
}

test('smoke: menu → New Game → intro → playing, canvas non-black and live, no console errors for 5 s', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

  await page.goto('/');
  const canvas = page.locator('#game');
  await expect(canvas).toHaveJSProperty('width', W);
  await expect(canvas).toHaveJSProperty('height', H);

  // Title: drawn (non-black) but not the world. A fresh context has no save, so New Game is the selected first item.
  await expect.poll(async () => (await readFrame(page)).nonBlack).toBeGreaterThan(WORLD_MIN_NON_BLACK);
  const title = await readFrame(page);
  expect(isWorld(title)).toBe(false);

  // New Game → intro: another still screen, still not the world.
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await readFrame(page)).hash).not.toBe(title.hash);
  const intro = await readFrame(page);
  expect(isWorld(intro)).toBe(false);
  expect(intro.nonBlack).toBeGreaterThan(WORLD_MIN_NON_BLACK);

  // The intro takes only a fresh key at least ANY_KEY_GUARD_SEC (0.5 s) after it appeared.
  await page.waitForTimeout(800);
  await page.keyboard.press('Enter');
  await expect.poll(async () => isWorld(await readFrame(page))).toBe(true);
  const first = await readFrame(page);

  // Stay in play for 5 s. Headless Chromium refuses the pointer lock, so this is unlocked play: the live world frame
  // plus "Click to play", the sim paused; with the lock granted the same criterion holds. The frame must stay live at
  // both ends of the stay: even with the sim paused, every lamp's intensity steps 14 times a second on render time
  // (flick, render/lighting.ts; steady lamps by up to 2.5%), and at the level 1 start that changes the view rows'
  // hash between any two samples 100 ms apart (measured: 50 distinct in 50). A frozen frame never changes.
  await expect.poll(async () => (await readFrame(page)).hash, { timeout: LIVE_TIMEOUT_MS }).not.toBe(first.hash);
  await page.waitForTimeout(5000);
  const later = await readFrame(page);
  expect(isWorld(later)).toBe(true);
  await expect.poll(async () => (await readFrame(page)).hash, { timeout: LIVE_TIMEOUT_MS }).not.toBe(later.hash);
  expect(errors).toEqual([]);
});
