import type { SimEvent, WeaponId } from '../sim/types';
import { WEAPONS } from '../sim/weapons';
import { SCREEN_W, VIEW_H } from './framebuffer';
import type { Framebuffer } from './framebuffer';
import { PLANE_LEN } from './raycast';

/** Length of each crosshair arm in pixels. */
export const CROSSHAIR_ARM = 3;
const MIN_GAP = 2;
/** How long a hit, and a kill, stays confirmed on the crosshair (seconds of render time). */
export const HIT_CONFIRM_SEC = 0.15;
export const KILL_CONFIRM_SEC = 0.3;
/** Fraction of the confirm time shown at full strength before it fades out. */
const HIT_HOLD = 0.5;
/** Diagonal distance from the centre to the first pixel of a hit tick, and tick lengths for a hit and a kill. */
const TICK_START = 2;
const TICK_LEN = 2;
const TICK_LEN_KILL = 3;

type Rgb = readonly [number, number, number];
/** Pale warm grey arms, a slightly brighter tone for the hit ticks, and a dark shadow that outlines both. */
const INK: Rgb = [214, 204, 184];
const INK_ALPHA = 0.85;
const HOT: Rgb = [240, 230, 208];
const HOT_ALPHA = 0.9;
/** A kill's ticks are brighter still, and two pixels thick. */
const KILL: Rgb = [250, 242, 224];
const KILL_ALPHA = 1;
const SHADOW: Rgb = [14, 12, 10];
const SHADOW_ALPHA = 0.7;

/**
 * Pixels from the centre to the inner end of each arm: the weapon's half-spread projected on the screen (the screen
 * half-width spans PLANE_LEN at distance 1), so every shot lands inside the gap.
 */
export function crosshairGap(weapon: WeaponId): number {
  return Math.max(MIN_GAP, Math.round((Math.tan(WEAPONS[weapon].spread / 2) * (SCREEN_W / 2)) / PLANE_LEN));
}

/** What the crosshair shows on top of its arms: a hit or kill confirm fading out as `strength` goes 1 -> 0. */
export interface HitMark {
  kill: boolean;
  strength: number;
}

/**
 * Render-side hit confirm. Feed it the tick's drained sim events; a `hit` on an enemy shows the mark for
 * HIT_CONFIRM_SEC from the next rendered frame, a kill (that enemy's `death` in the same batch) for KILL_CONFIRM_SEC.
 * Every new hit re-flashes the mark at full strength (automatic fire keeps it up); a plain hit landing while a kill is
 * still showing keeps the kill shape. Hits on the player never show.
 */
export class HitConfirm {
  private pending: 'hit' | 'kill' | null = null;
  private kill = false;
  private start = -Infinity;
  private end = -Infinity;
  /** The one mark object handed out by `sample`, so a frame allocates nothing. */
  private readonly mark: HitMark = { kill: false, strength: 0 };

  track(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.t !== 'hit' || typeof e.target !== 'number') continue;
      const id = e.target;
      const killed = events.some((d) => d.t === 'death' && d.enemy === id);
      if (killed) this.pending = 'kill';
      else this.pending ??= 'hit';
    }
  }

  /**
   * The mark to draw at render time `t` (seconds), or null. The returned object is reused by the next call: read it,
   * do not keep it.
   */
  sample(t: number): HitMark | null {
    if (this.pending) {
      const kill = this.pending === 'kill';
      const end = t + (kill ? KILL_CONFIRM_SEC : HIT_CONFIRM_SEC);
      const showingKill = this.kill && t < this.end;
      this.kill = kill || showingKill;
      this.start = t;
      this.end = showingKill ? Math.max(this.end, end) : end;
      this.pending = null;
    }
    if (t < this.start || t >= this.end) return null;
    const u = (t - this.start) / (this.end - this.start);
    this.mark.kill = this.kill;
    this.mark.strength = u < HIT_HOLD ? 1 : (1 - u) / (1 - HIT_HOLD);
    return this.mark;
  }
}

/** Pixel offsets from the centre, as dx, dy pairs. */
type Offsets = readonly number[];

/** The offsets 8-adjacent to `ink` that are not ink themselves: its one-pixel shadow outline. */
function outlineOf(ink: Offsets): number[] {
  const key = (dx: number, dy: number): number => (dy + 64) * 128 + dx + 64;
  const taken = new Set<number>();
  for (let i = 0; i < ink.length; i += 2) taken.add(key(ink[i]!, ink[i + 1]!));
  const out: number[] = [];
  for (let i = 0; i < ink.length; i += 2) {
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const dx = ink[i]! + ox;
        const dy = ink[i + 1]! + oy;
        if (taken.has(key(dx, dy))) continue;
        taken.add(key(dx, dy));
        out.push(dx, dy);
      }
    }
  }
  return out;
}

interface Shape {
  ink: Offsets;
  shadow: Offsets;
}

function shape(ink: number[]): Shape {
  return { ink, shadow: outlineOf(ink) };
}

/** A plus with a gap for firearms; a single dot for a weapon without spread (the knife reaches one tile). */
function arms(weapon: WeaponId): Shape {
  if (WEAPONS[weapon].spread <= 0) return shape([0, 0]);
  const gap = crosshairGap(weapon);
  const ink: number[] = [];
  for (let i = gap; i < gap + CROSSHAIR_ARM; i++) ink.push(i, 0, -i, 0, 0, i, 0, -i);
  return shape(ink);
}

/** Four diagonal ticks `len` long; `thick` adds a second pixel on the outer side of each, for a kill. */
function ticks(len: number, thick: boolean): Shape {
  const ink: number[] = [];
  for (let i = TICK_START; i < TICK_START + len; i++) {
    for (const sx of [1, -1]) {
      for (const sy of [1, -1]) {
        ink.push(sx * i, sy * i);
        if (thick) ink.push(sx * (i + 1), sy * i);
      }
    }
  }
  return shape(ink);
}

const ARMS: Record<WeaponId, Shape> = { knife: arms('knife'), pistol: arms('pistol'), lmg: arms('lmg'), hmg: arms('hmg') };
const HIT_TICKS = ticks(TICK_LEN, false);
const KILL_TICKS = ticks(TICK_LEN_KILL, true);

/** Blends `c` at `alpha` over the packed ABGR pixels at the given offsets from the view centre (view rows only). */
function blend(fb: Framebuffer, offsets: Offsets, c: Rgb, alpha: number): void {
  const cx = SCREEN_W / 2;
  const cy = VIEW_H / 2;
  const k = 1 - alpha;
  for (let i = 0; i < offsets.length; i += 2) {
    const x = cx + offsets[i]!;
    const y = cy + offsets[i + 1]!;
    if (x < 0 || x >= fb.w || y < 0 || y >= VIEW_H) continue;
    const p = y * fb.w + x;
    const v = fb.out[p]!;
    const r = Math.round((v & 255) * k + c[0] * alpha);
    const g = Math.round(((v >>> 8) & 255) * k + c[1] * alpha);
    const b = Math.round(((v >>> 16) & 255) * k + c[2] * alpha);
    fb.out[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
  }
}

/**
 * Draws the crosshair for `weapon` at the view centre straight into the packed output, so it must run after
 * postProcess: it is never fogged, tonemapped or dithered and sits over the weapon. `hit` adds four diagonal ticks.
 */
export function drawCrosshair(fb: Framebuffer, weapon: WeaponId, hit: HitMark | null = null): void {
  const a = ARMS[weapon];
  blend(fb, a.shadow, SHADOW, SHADOW_ALPHA);
  blend(fb, a.ink, INK, INK_ALPHA);
  if (!hit || hit.strength <= 0) return;
  const t = hit.kill ? KILL_TICKS : HIT_TICKS;
  const s = Math.min(1, hit.strength);
  blend(fb, t.shadow, SHADOW, SHADOW_ALPHA * s);
  blend(fb, t.ink, hit.kill ? KILL : HOT, (hit.kill ? KILL_ALPHA : HOT_ALPHA) * s);
}
