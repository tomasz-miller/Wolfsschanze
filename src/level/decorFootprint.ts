import { DEFAULT_DECOR_FACING } from './facing';
import type { DecorSprite, LevelObject } from './types';

/**
 * Floor footprint of each decor kind in tiles: `width` across the front, `depth` front to back. These are the art
 * frame widths (front view, side view; outline included) times the sprite pixel size GUARD_SCALE / 48 = 0.01875,
 * kept here as numbers so the sim never imports art or render code; tests/art/decorFootprint.test.ts checks that
 * they match the art.
 */
export const DECOR_FOOTPRINT: Readonly<Record<DecorSprite, { readonly width: number; readonly depth: number }>> = {
  table: { width: 0.6375, depth: 0.375 },
  barrel: { width: 0.35625, depth: 0.35625 },
  locker: { width: 0.4875, depth: 0.2625 },
  bunk: { width: 0.9, depth: 0.45 },
};

/**
 * Contact tolerance for footprints: a body this close to a face touches it without overlapping (decorCollision.ts),
 * and a footprint edge this far past its tile border still counts as inside the tile (DECOR_INVALID).
 */
export const FOOTPRINT_EPS = 1e-9;

/** Axis-aligned rectangle in tile coordinates, x0 < x1 and y0 < y1. */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * The floor rectangle a decor object stands on, centred on (x, y): for facing N or S the width runs along x and the
 * depth along y; for E or W the other way round.
 */
export function decorRect(o: Extract<LevelObject, { type: 'decor' }>): Rect {
  const { width, depth } = DECOR_FOOTPRINT[o.sprite];
  const f = o.facing ?? DEFAULT_DECOR_FACING;
  const ns = f === 'N' || f === 'S';
  const hx = (ns ? width : depth) / 2;
  const hy = (ns ? depth : width) / 2;
  return { x0: o.x - hx, y0: o.y - hy, x1: o.x + hx, y1: o.y + hy };
}

/** True if the decor's footprint lies within its own tile (edges on the tile border allowed, within FOOTPRINT_EPS). */
export function footprintInTile(o: Extract<LevelObject, { type: 'decor' }>): boolean {
  const r = decorRect(o);
  const tx = Math.floor(o.x);
  const ty = Math.floor(o.y);
  return (
    r.x0 >= tx - FOOTPRINT_EPS &&
    r.x1 <= tx + 1 + FOOTPRINT_EPS &&
    r.y0 >= ty - FOOTPRINT_EPS &&
    r.y1 <= ty + 1 + FOOTPRINT_EPS
  );
}
