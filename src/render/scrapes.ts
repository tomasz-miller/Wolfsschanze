import type { ParsedLevel } from '../level/parse';
import { TEX } from './framebuffer';

/**
 * Floor scrapes in front of secret walls: a faint tell for an attentive player. A floor tile's value says on which of
 * its sides a pushwall stands (at level load; the marks are old wear, so they stay after the wall has moved).
 */
export const SCRAPE_N = 1;
export const SCRAPE_E = 2;
export const SCRAPE_S = 4;
export const SCRAPE_W = 8;

/** Texels the marks reach from the wall line. */
const REACH_TEXELS = 10;
/** The same in tiles. */
export const SCRAPE_REACH = REACH_TEXELS / TEX;

/**
 * Marks for a wall on the north side, as [along the wall, first texel from the wall, last texel, darkest factor]:
 * two drag lines square to the wall, where the block's edges ran, each two texels wide with a softer inner line, and
 * short stray ones. Each fades away from the wall.
 */
const MARKS: readonly (readonly [number, number, number, number])[] = [
  [6, 0, REACH_TEXELS - 1, 0.6],
  [7, 0, REACH_TEXELS - 2, 0.72],
  [25, 0, REACH_TEXELS - 3, 0.6],
  [24, 0, REACH_TEXELS - 4, 0.72],
  [5, 1, 6, 0.78],
  [26, 0, 4, 0.78],
  [8, 4, 7, 0.7],
];

/** How much of a mark's darkness is gone at its far end. */
const FADE = 0.45;

function sideMask(bit: number): Float32Array {
  const m = new Float32Array(TEX * TEX).fill(1);
  for (const [along, from, to, dark] of MARKS) {
    for (let d = from; d <= to; d++) {
      const k = dark + ((1 - dark) * FADE * (d - from)) / Math.max(1, to - from);
      // Turn the north-side drawing to the side the wall is on.
      let x = along;
      let y = d;
      if (bit === SCRAPE_S) {
        x = TEX - 1 - along;
        y = TEX - 1 - d;
      } else if (bit === SCRAPE_W) {
        x = d;
        y = TEX - 1 - along;
      } else if (bit === SCRAPE_E) {
        x = TEX - 1 - d;
        y = along;
      }
      m[y * TEX + x] = k;
    }
  }
  return m;
}

/** Floor texel multipliers (TEX * TEX, 1 = untouched) for every combination of sides; index 0 is all ones. */
export const SCRAPE_MASKS: readonly Float32Array[] = (() => {
  const sides = [SCRAPE_N, SCRAPE_E, SCRAPE_S, SCRAPE_W].map((bit) => ({ bit, mask: sideMask(bit) }));
  const out: Float32Array[] = [];
  for (let bits = 0; bits < 16; bits++) {
    const m = new Float32Array(TEX * TEX).fill(1);
    for (const s of sides) {
      if (bits & s.bit) for (let i = 0; i < m.length; i++) m[i] = m[i]! * s.mask[i]!;
    }
    out.push(m);
  }
  return out;
})();

const cache = new WeakMap<ParsedLevel, Uint8Array>();

/** Per tile: the SCRAPE_* sides of an empty tile that touch a pushwall, 0 elsewhere. Computed once per parsed level. */
export function scrapeTiles(level: ParsedLevel): Uint8Array {
  const hit = cache.get(level);
  if (hit) return hit;
  const { width, height, tiles } = level;
  const out = new Uint8Array(width * height);
  const mark = (x: number, y: number, bit: number): void => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    if (tiles[y * width + x] === 'empty') out[y * width + x] = out[y * width + x]! | bit;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (tiles[y * width + x] !== 'pushwall') continue;
      mark(x, y - 1, SCRAPE_S);
      mark(x, y + 1, SCRAPE_N);
      mark(x - 1, y, SCRAPE_E);
      mark(x + 1, y, SCRAPE_W);
    }
  }
  cache.set(level, out);
  return out;
}
