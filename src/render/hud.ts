import { CARTRIDGE_ICON, DROP_ICON, KEY_ICON, SLOT_DIGITS, WEAPON_ICONS } from '../art/hudIcons';
import type { Icon } from '../art/hudIcons';
import { C, PALETTE } from '../art/palette';
import { PORTRAIT_H, PORTRAIT_W, buildPortrait, portraitFrame } from '../art/portrait';
import type { Gaze } from '../art/portrait';
import type { Player, SimEvent, WeaponId } from '../sim/types';
import { GLYPH_H, drawText } from './font';
import { HUD_H, SCREEN_H, VIEW_H } from './framebuffer';
import type { Framebuffer } from './framebuffer';

/** Health below this is drawn in HUD_WARN. */
export const HEALTH_WARN = 25;
/** How long the portrait winces after a hit on the player (seconds of render time). */
export const WINCE_SEC = 0.3;

/**
 * The portrait's glances, in seconds of render time. He looks ahead for GAZE_AHEAD_MIN_SEC to GAZE_AHEAD_MAX_SEC,
 * glances to one side for GAZE_GLANCE_MIN_SEC to GAZE_GLANCE_MAX_SEC and looks ahead again; in one cycle out of
 * GAZE_DOUBLE_EVERY (on average) he glances to the other side straight after. Lengths and sides come from a hash
 * of the cycle number, and the schedule repeats after GAZE_CYCLES cycles (about a minute and a half).
 */
export const GAZE_AHEAD_MIN_SEC = 1.5;
export const GAZE_AHEAD_MAX_SEC = 3.0;
export const GAZE_GLANCE_MIN_SEC = 0.4;
export const GAZE_GLANCE_MAX_SEC = 0.8;
export const GAZE_DOUBLE_EVERY = 4;
export const GAZE_CYCLES = 32;

/** Packed ABGR from 0..255 channels. */
function abgr(r: number, g: number, b: number): number {
  return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
}
function pal(i: number): number {
  const [r, g, b] = PALETTE[i]!;
  return abgr(r, g, b);
}
/** A darker shade of a packed colour: every channel times `k`. */
function shade(c: number, k: number): number {
  return abgr(Math.round((c & 255) * k), Math.round(((c >>> 8) & 255) * k), Math.round(((c >>> 16) & 255) * k));
}

/**
 * Fixed colours: a dark warm-steel bar under a thin line (owner's choice over near-black), pale numbers, grey icons;
 * red only for low health and no ammo. Empty slots and missing weapons sit just above the bar so they stay visible.
 */
export const BAR = abgr(33, 30, 26);
const TOP_LINE = abgr(74, 67, 56);
const SEPARATOR = abgr(52, 48, 42);
export const VALUE = abgr(214, 206, 188);
/** Ammo while the knife is out: the shared pool, dimmed, because the knife uses none. */
export const VALUE_IDLE = abgr(104, 100, 92);
export const HUD_WARN = abgr(206, 56, 44);
const DROP = pal(C.crimson);
const SLOT_EMPTY = abgr(58, 54, 47);
/** Weapon icon colours: in hand, owned, owned without ammo, not owned. */
export const ICON_SELECTED = abgr(228, 220, 200);
export const ICON_OWNED = abgr(118, 114, 106);
export const ICON_EMPTY = abgr(84, 80, 72);
export const ICON_MISSING = abgr(56, 52, 45);
/** The slash over an owned firearm when the ammo is out. */
export const ICON_SLASH = abgr(184, 44, 36);
/** Grips and stocks are this much darker than the rest of an icon. */
const ICON_SHADE = 0.68;

export interface HudRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const ICON_Y = VIEW_H + 5;
const DIGIT_Y = VIEW_H + 16;
const UNDERLINE_Y = SCREEN_H - 2;
const NUMBER_Y = VIEW_H + 6;
const NUMBER_SCALE = 2;
const HEALTH_X = 34;
const AMMO_X = 94;
const WEAPONS_X = 140;
const WEAPON_GAP = 9;
const KEYS_X = 274;
const SEPARATORS = [28, 88, 132, 266] as const;
const SLOT_ORDER: readonly WeaponId[] = ['knife', 'pistol', 'lmg', 'hmg'];

/** Where the portrait is drawn: its feet on the bar's bottom edge. */
export const HUD_PORTRAIT: HudRect = { x: 4, y: SCREEN_H - PORTRAIT_H, w: PORTRAIT_W, h: PORTRAIT_H };

/** The slot of each weapon icon, in slot order from the left: the icon, its key digit and the selection line. */
export const HUD_WEAPON_SLOTS: Readonly<Record<WeaponId, HudRect>> = (() => {
  const slots = {} as Record<WeaponId, HudRect>;
  let x = WEAPONS_X;
  for (const id of SLOT_ORDER) {
    const w = WEAPON_ICONS[id].w;
    slots[id] = { x, y: ICON_Y, w, h: UNDERLINE_Y + 1 - ICON_Y };
    x += w + WEAPON_GAP;
  }
  return slots;
})();

/** Where the two key icons are drawn: centred vertically on the bar, the iron key 6 px right of the brass one. */
export const HUD_KEYS: Readonly<Record<'brass' | 'iron', HudRect>> = (() => {
  const y = VIEW_H + ((HUD_H - KEY_ICON.h) >> 1) + 1;
  const { w, h } = KEY_ICON;
  return { brass: { x: KEYS_X, y, w, h }, iron: { x: KEYS_X + w + 6, y, w, h } };
})();

const PORTRAIT = buildPortrait();
/** Palette index to packed colour, for the portrait. */
const PACKED = PALETTE.map((_, i) => pal(i));

/**
 * Tells the HUD when the hero's portrait should wince. Feed it each tick's drained sim events with the render time,
 * like HitConfirm and MessageTracker: a `hit` on the player starts WINCE_SEC of wincing, a new hit starts it again.
 */
export class WinceTracker {
  private end = -Infinity;

  track(events: readonly SimEvent[], timeSec: number): void {
    for (const e of events) if (e.t === 'hit' && e.target === 'player') this.end = timeSec + WINCE_SEC;
  }

  /** True while the wince shows at render time `t`. */
  active(t: number): boolean {
    return t < this.end;
  }
}

/** A number in [0, 1) from a cycle number and a salt: an integer mix, the same on every run. */
function gazeHash(cycle: number, salt: number): number {
  let h = (Math.imul(cycle + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 0x100000000;
}

/** The glance schedule: where he looks until each `end` (seconds from the start of the loop). */
const GAZE_SCHEDULE: readonly { end: number; gaze: Gaze }[] = (() => {
  const out: { end: number; gaze: Gaze }[] = [];
  let t = 0;
  const add = (len: number, gaze: Gaze): void => {
    t += len;
    out.push({ end: t, gaze });
  };
  const glance = (c: number, salt: number): number =>
    GAZE_GLANCE_MIN_SEC + (GAZE_GLANCE_MAX_SEC - GAZE_GLANCE_MIN_SEC) * gazeHash(c, salt);
  for (let c = 0; c < GAZE_CYCLES; c++) {
    add(GAZE_AHEAD_MIN_SEC + (GAZE_AHEAD_MAX_SEC - GAZE_AHEAD_MIN_SEC) * gazeHash(c, 0), 0);
    const side: Gaze = gazeHash(c, 1) < 0.5 ? -1 : 1;
    add(glance(c, 2), side);
    if (gazeHash(c, 3) * GAZE_DOUBLE_EVERY < 1) add(glance(c, 4), side < 0 ? 1 : -1);
  }
  return out;
})();
const GAZE_LOOP_SEC = GAZE_SCHEDULE[GAZE_SCHEDULE.length - 1]!.end;

/**
 * Where the portrait looks at render time `t` (seconds): mostly ahead, now and then a glance left or right. Pure, so
 * the eyes stand still whenever the renderer is not called. A time that is no time looks ahead.
 */
export function portraitGaze(t: number): Gaze {
  if (!(t >= 0) || !Number.isFinite(t)) return 0;
  const u = t % GAZE_LOOP_SEC;
  for (const seg of GAZE_SCHEDULE) if (u < seg.end) return seg.gaze;
  return 0;
}

function rect(fb: Framebuffer, x: number, y: number, w: number, h: number, c: number): void {
  for (let j = y; j < y + h; j++) fb.out.fill(c, j * fb.w + x, j * fb.w + x + w);
}

function drawIcon(fb: Framebuffer, icon: Icon, x: number, y: number, c: number, dark = shade(c, ICON_SHADE)): void {
  for (let j = 0; j < icon.h; j++) {
    for (let i = 0; i < icon.w; i++) {
      const v = icon.px[j * icon.w + i]!;
      if (v !== 0) fb.out[(y + j) * fb.w + x + i] = v === 1 ? c : dark;
    }
  }
}

function drawNumber(fb: Framebuffer, x: number, value: number, c: number): void {
  drawText(fb, x, NUMBER_Y, String(Math.max(0, Math.round(value))), c, NUMBER_SCALE);
}

function drawWeapons(fb: Framebuffer, p: Player): void {
  SLOT_ORDER.forEach((id, n) => {
    const { x, w } = HUD_WEAPON_SLOTS[id];
    const icon = WEAPON_ICONS[id];
    const owned = p.weapons.includes(id);
    const selected = owned && p.current === id;
    const empty = owned && id !== 'knife' && p.ammo <= 0;
    // One flat colour for a weapon he does not have: a silhouette, no shading.
    if (!owned) drawIcon(fb, icon, x, ICON_Y, ICON_MISSING, ICON_MISSING);
    else if (empty) drawIcon(fb, icon, x, ICON_Y, ICON_EMPTY, ICON_EMPTY);
    else drawIcon(fb, icon, x, ICON_Y, selected ? ICON_SELECTED : ICON_OWNED);
    if (empty) {
      // A short slash from lower left to upper right over the middle of the icon.
      const cx = x + (w >> 1);
      for (let k = -3; k <= 3; k++) fb.out[(ICON_Y + 4 - k) * fb.w + cx + k] = ICON_SLASH;
    }
    const digit = SLOT_DIGITS[n]!;
    const dc = selected ? VALUE : owned ? VALUE_IDLE : SLOT_EMPTY;
    drawIcon(fb, digit, x + ((w - digit.w) >> 1), DIGIT_Y, dc, dc);
    if (selected) rect(fb, x, UNDERLINE_Y, w, 1, VALUE);
  });
}

/**
 * The status bar in rows VIEW_H .. SCREEN_H - 1 (24 rows), drawn straight into the packed output in fixed colours:
 * never lit, fogged, gamma-corrected or dithered. From the left: the hero's portrait (its frame follows his health,
 * `wince` shows the wince frame, no health the dead one, `gaze` turns his eyes while he is unhurt or nearly so),
 * health beside a drop, ammo beside a cartridge, the four
 * weapon icons in slot order, the two keys.
 */
export function drawHud(fb: Framebuffer, p: Player, wince = false, gaze: Gaze = 0): void {
  rect(fb, 0, VIEW_H, fb.w, HUD_H, BAR);
  rect(fb, 0, VIEW_H, fb.w, 1, TOP_LINE);
  for (const x of SEPARATORS) rect(fb, x, VIEW_H + 6, 1, HUD_H - 11, SEPARATOR);

  const face = portraitFrame(PORTRAIT, p.health, wince, gaze);
  for (let j = 0; j < face.h; j++) {
    for (let i = 0; i < face.w; i++) {
      const v = face.px[j * face.w + i]!;
      if (v !== 0) fb.out[(HUD_PORTRAIT.y + j) * fb.w + HUD_PORTRAIT.x + i] = PACKED[v]!;
    }
  }

  const iconY = NUMBER_Y + ((GLYPH_H * NUMBER_SCALE - DROP_ICON.h) >> 1);
  drawIcon(fb, DROP_ICON, HEALTH_X, iconY, DROP);
  drawNumber(fb, HEALTH_X + DROP_ICON.w + 4, p.health, Math.round(p.health) < HEALTH_WARN ? HUD_WARN : VALUE);
  drawIcon(fb, CARTRIDGE_ICON, AMMO_X, iconY, pal(C.brassDark), pal(C.brass));
  drawNumber(fb, AMMO_X + CARTRIDGE_ICON.w + 4, p.ammo, p.current === 'knife' ? VALUE_IDLE : VALUE);

  drawWeapons(fb, p);

  const { brass, iron } = HUD_KEYS;
  const hasBrass = p.keys.brass;
  const hasIron = p.keys.iron;
  drawIcon(fb, KEY_ICON, brass.x, brass.y, hasBrass ? pal(C.brass) : SLOT_EMPTY, hasBrass ? pal(C.brassDark) : SLOT_EMPTY);
  drawIcon(fb, KEY_ICON, iron.x, iron.y, hasIron ? pal(C.iron) : SLOT_EMPTY, hasIron ? abgr(52, 58, 72) : SLOT_EMPTY);
}
