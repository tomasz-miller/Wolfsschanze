import type { Vec2 } from '../core/math';
import { decorRect } from '../level/decorFootprint';
import type { Rect } from '../level/decorFootprint';
import type { ParsedLevel } from '../level/parse';
import type { World } from './types';

/** Contact tolerance: a body this close to a face counts as touching it, not overlapping (float rounding). */
const EPS = 1e-9;

/**
 * Per level, the footprints of solid decor indexed by every tile they overlap (a footprint may reach into a
 * neighbouring tile). Decor whose centre is not on an empty tile blocks nothing, as before (the validator reports it
 * as DECOR_INVALID). The level is immutable, so the cache never goes stale.
 */
const indexCache = new WeakMap<ParsedLevel, (Rect[] | undefined)[]>();

function decorIndex(level: ParsedLevel): (Rect[] | undefined)[] {
  let index = indexCache.get(level);
  if (index) return index;
  const { width, height, tiles } = level;
  index = new Array<Rect[] | undefined>(width * height);
  for (const o of level.source.objects) {
    if (o.type !== 'decor' || !o.solid) continue;
    const cx = Math.floor(o.x);
    const cy = Math.floor(o.y);
    if (cx < 0 || cy < 0 || cx >= width || cy >= height || tiles[cy * width + cx] !== 'empty') continue;
    const r = decorRect(o);
    const tx1 = Math.min(width - 1, Math.ceil(r.x1) - 1);
    const ty1 = Math.min(height - 1, Math.ceil(r.y1) - 1);
    for (let ty = Math.max(0, Math.floor(r.y0)); ty <= ty1; ty++) {
      for (let tx = Math.max(0, Math.floor(r.x0)); tx <= tx1; tx++) {
        const i = ty * width + tx;
        (index[i] ??= []).push(r);
      }
    }
  }
  indexCache.set(level, index);
  return index;
}

/**
 * Limits a move of the square body at `pos` (half-size `r`) along `axis` to the coordinate `to` so that it does not
 * run into a solid decor footprint. Only footprints in the tiles the body sweeps are tested. A move that starts outside
 * a footprint stops exactly at its face (`face ∓ r`); touching a face (within EPS) is not an overlap, so the body
 * slides along it. A move that starts overlapping (a level edit, say) is allowed when it leads away from the
 * footprint's centre along the axis and refused when it leads towards it, so a body is never trapped or teleported.
 */
export function clampAgainstDecor(world: World, pos: Vec2, r: number, axis: 'x' | 'y', to: number): number {
  const from = pos[axis];
  if (to === from) return to;
  const level = world.level;
  const index = decorIndex(level);
  const { width, height } = level;
  const other = axis === 'x' ? pos.y : pos.x;
  const forward = to > from;
  const aMax = axis === 'x' ? width - 1 : height - 1;
  const oMax = axis === 'x' ? height - 1 : width - 1;
  const a0 = Math.max(0, Math.floor(Math.min(from, to) - r));
  const a1 = Math.min(aMax, Math.ceil(Math.max(from, to) + r) - 1);
  const o0 = Math.max(0, Math.floor(other - r));
  const o1 = Math.min(oMax, Math.ceil(other + r) - 1);
  let value = to;
  for (let a = a0; a <= a1; a++) {
    for (let o = o0; o <= o1; o++) {
      const rects = axis === 'x' ? index[o * width + a] : index[a * width + o];
      if (rects === undefined) continue;
      for (const rect of rects) {
        const lo = axis === 'x' ? rect.x0 : rect.y0;
        const hi = axis === 'x' ? rect.x1 : rect.y1;
        const olo = axis === 'x' ? rect.y0 : rect.x0;
        const ohi = axis === 'x' ? rect.y1 : rect.x1;
        // Beside the footprint on the other axis (or flush with it): no contact.
        if (other + r <= olo + EPS || other - r >= ohi - EPS) continue;
        let limit: number;
        if (from + r > lo + EPS && from - r < hi - EPS) {
          // Already overlapping: refuse only a move towards the footprint's centre.
          if ((to - from) * ((lo + hi) / 2 - from) <= 0) continue;
          limit = from;
        } else if (forward) {
          if (from - r >= hi - EPS) continue;
          limit = Math.max(from, lo - r);
        } else {
          if (from + r <= lo + EPS) continue;
          limit = Math.min(from, hi + r);
        }
        if (forward ? limit < value : limit > value) value = limit;
      }
    }
  }
  return value;
}
