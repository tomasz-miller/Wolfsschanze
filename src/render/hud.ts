import { C, PALETTE } from '../art/palette';
import type { Player } from '../sim/types';
import { TEXT } from '../ui/text';
import { GLYPH_H, drawText, textWidth } from './font';
import { SCREEN_H, SCREEN_W, VIEW_H } from './framebuffer';
import type { Framebuffer } from './framebuffer';

/** Health below this is drawn in HUD_WARN. */
export const HEALTH_WARN = 25;

/** Packed ABGR from 0..255 channels. */
function abgr(r: number, g: number, b: number): number {
  return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
}
function pal(i: number): number {
  const [r, g, b] = PALETTE[i]!;
  return abgr(r, g, b);
}

/** Fixed colours: a dark warm-grey steel plate with recessed panels, pale text, red only for low health. */
const PLATE = [40, 38, 34] as const;
const EDGE = abgr(8, 7, 6);
const BEVEL = abgr(78, 74, 66);
const PLATE_LOW = abgr(22, 21, 19);
const WELL = abgr(15, 14, 13);
const WELL_SHADOW = abgr(5, 5, 5);
const WELL_LIGHT = abgr(62, 59, 53);
const LABEL = abgr(122, 116, 104);
const VALUE = abgr(226, 218, 198);
/** Ammo while the knife is out: the shared pool, dimmed, because the knife uses none. */
const VALUE_IDLE = abgr(112, 106, 96);
const CAPTION = abgr(104, 98, 88);
export const HUD_WARN = abgr(206, 56, 44);
const SLOT_EMPTY = abgr(44, 42, 38);
const KEY_COLOURS = {
  brass: [pal(C.brass), pal(C.brassDark)],
  iron: [pal(C.iron), abgr(52, 58, 72)],
} as const;

/** Panels: left x, width. All share the rows WELL_Y .. WELL_Y + WELL_H - 1. */
const WELL_Y = VIEW_H + 3;
const WELL_H = 27;
const HEALTH_X = 8;
const AMMO_X = 72;
const NUM_W = 60;
const PORTRAIT_X = 140;
const PORTRAIT_W = 40;
const WEAPON_X = 188;
const WEAPON_W = 72;
const KEYS_X = 264;
const KEYS_W = 48;
const LABEL_Y = WELL_Y + 2;
const VALUE_Y = WELL_Y + 11;
const CAPTION_Y = WELL_Y + WELL_H + 2;

const LABELS = {
  health: TEXT.hudHealth.toUpperCase(),
  ammo: TEXT.hudAmmo.toUpperCase(),
  weapon: TEXT.hudWeapon.toUpperCase(),
  keys: TEXT.hudKeys.toUpperCase(),
};
const WEAPON_NAMES = {
  knife: TEXT.weapons.knife.toUpperCase(),
  pistol: TEXT.weapons.pistol.toUpperCase(),
  lmg: TEXT.weapons.lmg.toUpperCase(),
  hmg: TEXT.weapons.hmg.toUpperCase(),
};

/** The plate: brushed noise from a fixed hash, so it never changes between frames. Built once. */
const PLATE_ROWS = new Uint32Array(SCREEN_W * (SCREEN_H - VIEW_H));
for (let y = 0; y < SCREEN_H - VIEW_H; y++) {
  for (let x = 0; x < SCREEN_W; x++) {
    let h = Math.imul(x * 374761393 + y * 668265263, 1274126177) >>> 0;
    h = (h ^ (h >>> 13)) >>> 0;
    const n = (h % 5) - 2 + ((y & 1) === 0 ? 1 : 0);
    PLATE_ROWS[y * SCREEN_W + x] = abgr(PLATE[0] + n, PLATE[1] + n, PLATE[2] + n);
  }
}

function rect(fb: Framebuffer, x: number, y: number, w: number, h: number, c: number): void {
  for (let j = y; j < y + h; j++) fb.out.fill(c, j * fb.w + x, j * fb.w + x + w);
}

/** A recessed panel: dark inside, shadow on the top and left edges, a faint light on the bottom and right. */
function well(fb: Framebuffer, x: number, y: number, w: number, h: number): void {
  rect(fb, x, y, w, h, WELL);
  rect(fb, x, y, w, 1, WELL_SHADOW);
  rect(fb, x, y, 1, h, WELL_SHADOW);
  rect(fb, x, y + h - 1, w, 1, WELL_LIGHT);
  rect(fb, x + w - 1, y + 1, 1, h - 1, WELL_LIGHT);
}

function centred(fb: Framebuffer, x: number, w: number, y: number, s: string, c: number, scale = 1): void {
  drawText(fb, x + Math.floor((w - textWidth(s, scale)) / 2), y, s, c, scale);
}

/** A panel with a small label on top and a big two-times number under it. */
function numberPanel(fb: Framebuffer, x: number, label: string, value: number, c: number): void {
  well(fb, x, WELL_Y, NUM_W, WELL_H);
  centred(fb, x, NUM_W, LABEL_Y, label, LABEL);
  centred(fb, x, NUM_W, VALUE_Y, String(Math.max(0, Math.round(value))), c, 2);
}

/** A key lying on its side, 15 x 7: a ring bow on the left, the shaft, the bits hanging down (drawn in the shade). */
const KEY = [
  '..###..........',
  '.#...#.........',
  '#.....#........',
  '#.....#########',
  '#.....#...bb.b.',
  '.#...#....bb.b.',
  '..###..........',
];
const KEY_W = KEY[0]!.length;

function drawKey(fb: Framebuffer, x: number, y: number, kind: 'brass' | 'iron', owned: boolean): void {
  const [lit, dark] = KEY_COLOURS[kind];
  KEY.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i] === '.') continue;
      fb.out[(y + j) * fb.w + x + i] = !owned ? SLOT_EMPTY : row[i] === 'b' ? dark : lit;
    }
  });
}

/**
 * Portrait slot: a code-drawn placeholder head of Dąb (flat cap, shadowed face, leather collar) in muted tones, until
 * real portrait art exists. No insignia.
 */
const PORTRAIT = [
  '...................',
  '......#######......',
  '....###########....',
  '...#############...',
  '..###############..',
  '....sssssssssss....',
  '....fEEffffEEfs....',
  '....ffffffffffs....',
  '....ffffffffffs....',
  '....ffffffffffs....',
  '....fffffnfffss....',
  '....fffffnnffss....',
  '.....ffffffffs.....',
  '.....ffmmmmffs.....',
  '......ffffffs......',
  '.......sssss.......',
  '.......sssss.......',
  '....LLLsssssLLL....',
  '..LLLLLLsssLLLLLL..',
  '.LLLLLLLLLLLLLLLLL.',
  'LLLLLLLLLLLLLLLLLLL',
  'LLLLLLLLLLLLLLLLLLL',
];
const PORTRAIT_INK: Record<string, number> = {
  '#': abgr(34, 32, 30), // cap
  f: abgr(150, 124, 104), // face
  s: abgr(96, 76, 64), // face in shadow
  n: abgr(118, 96, 80), // nose shadow
  E: abgr(24, 20, 18), // eyes
  m: abgr(84, 60, 52), // mouth
  L: pal(C.belt), // leather jacket
};

function drawPortrait(fb: Framebuffer): void {
  well(fb, PORTRAIT_X, WELL_Y, PORTRAIT_W, WELL_H);
  const x0 = PORTRAIT_X + Math.floor((PORTRAIT_W - PORTRAIT[0]!.length) / 2);
  const y0 = WELL_Y + WELL_H - 1 - PORTRAIT.length;
  PORTRAIT.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const c = PORTRAIT_INK[row[i]!];
      if (c !== undefined) fb.out[(y0 + j) * fb.w + x0 + i] = c;
    }
  });
}

/**
 * The status bar in rows VIEW_H .. SCREEN_H - 1, drawn straight into the packed output in fixed colours: never lit,
 * fogged, gamma-corrected or dithered. Health and ammo as big numbers, the weapon's name, the two key slots, a
 * portrait slot, and the level name as a small caption under the portrait.
 */
export function drawHud(fb: Framebuffer, p: Player, levelName: string): void {
  const start = VIEW_H * fb.w;
  fb.out.set(PLATE_ROWS, start);
  rect(fb, 0, VIEW_H, fb.w, 1, EDGE);
  rect(fb, 0, VIEW_H + 1, fb.w, 1, BEVEL);
  rect(fb, 0, SCREEN_H - 1, fb.w, 1, PLATE_LOW);

  numberPanel(fb, HEALTH_X, LABELS.health, p.health, p.health < HEALTH_WARN ? HUD_WARN : VALUE);
  numberPanel(fb, AMMO_X, LABELS.ammo, p.ammo, p.current === 'knife' ? VALUE_IDLE : VALUE);
  drawPortrait(fb);

  well(fb, WEAPON_X, WELL_Y, WEAPON_W, WELL_H);
  centred(fb, WEAPON_X, WEAPON_W, LABEL_Y, LABELS.weapon, LABEL);
  centred(fb, WEAPON_X, WEAPON_W, VALUE_Y + Math.floor(GLYPH_H / 2), WEAPON_NAMES[p.current], VALUE);

  well(fb, KEYS_X, WELL_Y, KEYS_W, WELL_H);
  centred(fb, KEYS_X, KEYS_W, LABEL_Y, LABELS.keys, LABEL);
  const keyGap = KEYS_W - 2 * KEY_W - 12;
  drawKey(fb, KEYS_X + 6, VALUE_Y + 3, 'brass', p.keys.brass);
  drawKey(fb, KEYS_X + 6 + KEY_W + keyGap, VALUE_Y + 3, 'iron', p.keys.iron);

  centred(fb, PORTRAIT_X - 60, PORTRAIT_W + 120, CAPTION_Y, levelName.toUpperCase(), CAPTION);
}
