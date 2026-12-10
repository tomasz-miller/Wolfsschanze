import { VIEW_H } from './framebuffer';
import type { Framebuffer } from './framebuffer';
import { EYE_Z } from './raycast';

/**
 * Death camera (Task 18d): when Dąb dies the head falls to the floor, the view rolls onto its side, the weapon drops
 * out of sight and the picture darkens; only then the death text shows. Render-side only: the sim does not step after
 * death. Every number here is for Tomasz to tune by eye.
 */

/** Length of the fall, seconds: eye height and roll ease in (accelerating, like a falling head). */
export const DEATH_FALL_SEC = 0.8;
/** Eye height at the end of the fall, in wall heights above the floor (standing: EYE_Z = 0.5). */
export const DEATH_EYE_Z = 0.06;
/** Roll at the end of the fall, radians, clockwise as seen on screen: the horizon ends vertical. */
export const DEATH_ROLL = Math.PI / 2;
/** The weapon has slid down out of the view by this time, seconds (half the fall), and is not drawn after it. */
export const DEATH_WEAPON_SEC = DEATH_FALL_SEC / 2;
/** After the fall the view rows fade over this many seconds... */
export const DEATH_DARK_SEC = 1.0;
/** ...to this fraction of their brightness (the packed colour is multiplied; HUD rows keep theirs). */
export const DEATH_DARK_LEVEL = 0.2;
/** The death text shows, and the any-key guard starts, this long after the death: fall plus darkening. */
export const DEATH_TEXT_SEC = DEATH_FALL_SEC + DEATH_DARK_SEC;

/** The pose of the death camera at one moment. */
export interface DeathCam {
  /** Eye height in wall heights: EYE_Z down to DEATH_EYE_Z. */
  z: number;
  /** Roll of the picture in radians, clockwise on screen: 0 up to DEATH_ROLL. */
  roll: number;
  /** Share of the weapon sprite's height it has slid down: 0 in hand, 1 gone (not drawn). */
  weaponDrop: number;
  /** Share of the view's brightness taken away: 0 up to 1 - DEATH_DARK_LEVEL. */
  dark: number;
  /** The death screen's text shows (and its any-key guard runs) from now on. */
  textVisible: boolean;
}

const clamp01 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v);

/**
 * The death camera `t` render seconds after the death was seen (negative counts as 0). Every field is monotonic in
 * `t` and exact at its ends: the fall eases in quadratically over DEATH_FALL_SEC (the weapon over DEATH_WEAPON_SEC),
 * then the view darkens linearly over DEATH_DARK_SEC, then the text shows.
 */
export function deathCam(t: number): DeathCam {
  const fall = clamp01(t / DEATH_FALL_SEC);
  const p = fall * fall;
  const w = clamp01(t / DEATH_WEAPON_SEC);
  const d = clamp01((t - DEATH_FALL_SEC) / DEATH_DARK_SEC);
  return {
    z: EYE_Z * (1 - p) + DEATH_EYE_Z * p,
    roll: DEATH_ROLL * p,
    weaponDrop: w * w,
    dark: (1 - DEATH_DARK_LEVEL) * d,
    textVisible: t >= DEATH_TEXT_SEC,
  };
}

/**
 * Zoom that leaves no empty corner when a W x H view is rotated by `angle`: the rotated view must cover the frame,
 * max((W cos + H sin) / W, (W sin + H cos) / H). 1 at 0, 2 at 90 degrees for 320 x 160.
 */
export function rollZoom(angle: number, w = 320, h = VIEW_H): number {
  const c = Math.abs(Math.cos(angle));
  const s = Math.abs(Math.sin(angle));
  return Math.max((w * c + h * s) / w, (w * s + h * c) / h);
}

/** Copy of the view rows for rollView; allocated once (per framebuffer width). */
let scratch: Uint32Array | null = null;

/** A pixel that no source pixel reaches: black. The zoom keeps every view pixel inside the source, so none is. */
const UNWRITTEN = 0xff000000;

/**
 * Rotates the packed view rows (fb.out rows 0..VIEW_H-1) about the view centre by `angle` radians, clockwise on
 * screen, zoomed by rollZoom so no corner is left empty. Nearest neighbour, so the pixel look stays. HUD rows are
 * untouched. 0 leaves the frame as it is.
 */
export function rollView(fb: Framebuffer, angle: number): void {
  if (angle === 0) return;
  const { w, out } = fb;
  const h = VIEW_H;
  const n = w * h;
  if (!scratch || scratch.length !== n) scratch = new Uint32Array(n);
  const src = scratch;
  src.set(out.subarray(0, n));
  const k = rollZoom(angle, w, h);
  // Inverse map, screen y down: a source offset (dx, dy) shows at k * R(angle) * (dx, dy), so a destination pixel
  // reads the source at R(-angle) * (offset) / k.
  const c = Math.cos(angle) / k;
  const s = Math.sin(angle) / k;
  const cx = w / 2;
  const cy = h / 2;
  for (let y = 0; y < h; y++) {
    const dy = y + 0.5 - cy;
    let sx = cx + s * dy + c * (0.5 - cx);
    let sy = cy + c * dy - s * (0.5 - cx);
    let i = y * w;
    for (let x = 0; x < w; x++, i++, sx += c, sy -= s) {
      const ix = Math.floor(sx);
      const iy = Math.floor(sy);
      out[i] = ix >= 0 && ix < w && iy >= 0 && iy < h ? src[iy * w + ix]! : UNWRITTEN;
    }
  }
}

/** Multiplies every packed view pixel per channel by `1 - dark` (alpha kept); HUD rows untouched. 0 does nothing. */
export function darkenView(fb: Framebuffer, dark: number): void {
  if (dark <= 0) return;
  const k = Math.max(0, 1 - dark);
  const { out } = fb;
  const n = fb.w * VIEW_H;
  for (let i = 0; i < n; i++) {
    const v = out[i]!;
    const r = Math.round((v & 255) * k);
    const g = Math.round(((v >>> 8) & 255) * k);
    const b = Math.round(((v >>> 16) & 255) * k);
    out[i] = ((v & 0xff000000) | (b << 16) | (g << 8) | r) >>> 0;
  }
}
