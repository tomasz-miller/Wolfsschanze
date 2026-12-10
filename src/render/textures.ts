import { createRng } from '../core/rng';
import type { Rng } from '../core/rng';
import type { WallTex } from '../level/types';
import { TEX } from './framebuffer';

export type Texture = Float32Array;
export type TextureSet = Record<WallTex | 'doorFrame' | 'alarmSwitchOn' | 'floor' | 'ceiling', Texture>;

type Rgb = [number, number, number];

/** Builds a TEX*TEX*3 texture from a 0..255 colour function, stored as 0..1 (clamped). */
function makeTex(fn: (x: number, y: number) => Rgb): Texture {
  const t = new Float32Array(TEX * TEX * 3);
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      const c = fn(x, y);
      const i = (y * TEX + x) * 3;
      t[i] = Math.min(1, Math.max(0, c[0] / 255));
      t[i + 1] = Math.min(1, Math.max(0, c[1] / 255));
      t[i + 2] = Math.min(1, Math.max(0, c[2] / 255));
    }
  }
  return t;
}

function concreteAt(rng: Rng, x: number, y: number): Rgb {
  const row = y >> 3;
  const off = (row & 1) * 8;
  const mortar = y % 8 === 7 || (x + off) % 16 === 15;
  const n = rng.next() * 22 - 11;
  const b = mortar ? 62 : 112 + n + ((row * 7 + ((x + off) >> 4) * 13) % 9) * 2;
  return [b, b * 0.97, b * 0.9];
}

function steelAt(rng: Rng, x: number, y: number): Rgb {
  const band = y % 11 === 0;
  const rivet = (x === 3 || x === 28) && y % 6 === 3;
  const n = rng.next() * 8;
  let b = band ? 50 : 78 + n;
  if (rivet) b = 140;
  return [b * 0.85, b * 0.92, b];
}

/** Dark wood door with steel frame; `accent` paints a band and a lock plate. */
function doorTex(rng: Rng, accent: Rgb | null): Texture {
  return makeTex((x, y) => {
    const frame = x < 2 || x >= TEX - 2 || y < 2 || y >= TEX - 2;
    if (frame) {
      const b = 58 + rng.next() * 6;
      return [b * 0.85, b * 0.92, b];
    }
    if (accent) {
      const plate = x >= 22 && x <= 27 && y >= 12 && y <= 19;
      const band = y >= 14 && y <= 17;
      if (plate || band) {
        const k = 0.85 + rng.next() * 0.15;
        const keyhole = x >= 24 && x <= 25 && y >= 14 && y <= 17;
        const s = keyhole ? 0.25 : k;
        return [accent[0] * s, accent[1] * s, accent[2] * s];
      }
    }
    const plank = x % 8 === 0;
    const g = Math.sin(y * 0.5 + (x >> 3) * 1.7) * 6;
    const b = plank ? 22 : 52 + g + rng.next() * 8;
    return [b, b * 0.68, b * 0.45];
  });
}

/** Dark steel door jamb: recessed vertical guide rail in the middle, rivets along both edges. */
function doorFrameAt(rng: Rng, x: number, y: number): Rgb {
  const n = rng.next() * 6;
  const slot = x >= 13 && x <= 18;
  const slotEdge = x === 12 || x === 19;
  const rivet = (x === 4 || x === 27) && y % 8 === 4;
  let b = 46 + n;
  if (slot) b = 14 + n * 0.5 + (x === 15 || x === 16 ? 10 : 0);
  else if (slotEdge) b = 92;
  else if (x < 2 || x >= TEX - 2) b = 60 + n;
  if (rivet) b = 135;
  return [b * 0.8, b * 0.88, b];
}

/**
 * Alarm switch box, one brick wide and under two brick rows high, centred on the wall: a steel box with a vertical
 * slot, a pivot, and a lever with a red knob; a signal lamp top right; a hazard strip along the bottom.
 * Lever up = alarm off, lever down and the lamp lit = alarm on.
 */
const SWITCH_X = 11;
const SWITCH_Y = 9;
const SWITCH_OFF = [
  'hhhhhhhhho',
  'hmkKkkmllo',
  'hmdkkdmllo',
  'hmsaAsmmmo',
  'hmsaAsmmmo',
  'hmsaAsmrmo',
  'hmPppPmmmo',
  'hmsnnsmmmo',
  'hmsnnsmrmo',
  'hmsnnsmmmo',
  'hmsnnsmmmo',
  'hmmssmmmmo',
  'hybybybybo',
  'oooooooooo',
  ' xxxxxxxxxx',
];
const SWITCH_ON = [
  'hhhhhhhhho',
  'hmmssmmLWo',
  'hmsnnsmLLo',
  'hmsnnsmmmo',
  'hmsnnsmmmo',
  'hmsnnsmrmo',
  'hmPppPmmmo',
  'hmsaAsmmmo',
  'hmsaAsmrmo',
  'hmsaAsmmmo',
  'hmkKkkmmmo',
  'hmdkkdmmmo',
  'hybybybybo',
  'oooooooooo',
  ' xxxxxxxxxx',
];
const SWITCH_COLOURS: Record<string, Rgb> = {
  h: [128, 132, 140], // lit top and left edge
  o: [22, 23, 28], // shaded bottom and right edge
  m: [72, 76, 86], // box face
  s: [30, 31, 36], // slot rim
  n: [8, 8, 10], // slot
  a: [222, 222, 212], // lever arm
  A: [120, 120, 118], // lever arm, shaded side
  p: [172, 174, 178], // pivot
  P: [86, 88, 92],
  k: [186, 34, 26], // knob
  K: [246, 128, 104], // knob highlight
  d: [104, 18, 14], // knob shade
  l: [64, 12, 10], // lamp off
  L: [255, 52, 34], // lamp on
  W: [255, 190, 160], // lamp on, hot spot
  r: [136, 140, 148], // rivet
  y: [196, 160, 40], // hazard strip
  b: [20, 20, 22],
};
/** Texel rectangle (inclusive) of the signal lamp, which the renderer makes emissive while the alarm is on. */
export const SWITCH_LAMP = { x0: SWITCH_X + 7, y0: SWITCH_Y + 1, x1: SWITCH_X + 8, y1: SWITCH_Y + 2 } as const;

function paintSwitch(t: Texture, rows: readonly string[]): void {
  rows.forEach((row, ry) => {
    for (let rx = 0; rx < row.length; rx++) {
      const ch = row[rx]!;
      if (ch === ' ') continue;
      const i = ((SWITCH_Y + ry) * TEX + SWITCH_X + rx) * 3;
      if (ch === 'x') {
        // Shadow the box casts on the concrete below and to the right.
        t[i] = t[i]! * 0.55;
        t[i + 1] = t[i + 1]! * 0.55;
        t[i + 2] = t[i + 2]! * 0.55;
        continue;
      }
      const c = SWITCH_COLOURS[ch]!;
      t[i] = c[0] / 255;
      t[i + 1] = c[1] / 255;
      t[i + 2] = c[2] / 255;
    }
  });
}

/**
 * The tell of a secret wall, as marks on a copy of the concrete: a hairline gap down both edges of the block, and a
 * thin crack with a soft edge across two brick rows. Each entry darkens one texel; rows 0 and TEX - 1 stay untouched so
 * the wall tiles with its neighbours. Wear and construction only: nothing here may read as a door, a sign or a symbol.
 */
const SECRET_SEAM = 0.68;
const SECRET_CRACK = 0.67;
/** The crack's soft right edge, one texel wide. */
const SECRET_CRACK_EDGE = 0.86;
/** Crack texels, top to bottom: [x, y]. */
const SECRET_CRACK_PATH: readonly (readonly [number, number])[] = [
  [20, 9], [20, 10], [21, 11], [21, 12], [21, 13], [22, 14], [22, 16], [22, 17], [23, 18], [23, 19], [24, 20], [24, 21],
];

function secretFrom(concrete: Texture): Texture {
  const t = concrete.slice();
  const darken = (x: number, y: number, k: number): void => {
    const i = (y * TEX + x) * 3;
    t[i] = t[i]! * k;
    t[i + 1] = t[i + 1]! * k;
    t[i + 2] = t[i + 2]! * k;
  };
  for (let y = 1; y < TEX - 1; y++) {
    // Mortar rows stay: the gap shows only where it cuts a brick.
    if (y % 8 === 7) continue;
    darken(0, y, SECRET_SEAM);
    darken(TEX - 1, y, SECRET_SEAM);
  }
  for (const [x, y] of SECRET_CRACK_PATH) {
    darken(x, y, SECRET_CRACK);
    darken(x + 1, y, SECRET_CRACK_EDGE);
  }
  return t;
}

/** Deterministic procedural textures; consumes only createRng(seed). */
export function buildTextures(seed: number): TextureSet {
  const rng = createRng(seed);
  const concrete = makeTex((x, y) => concreteAt(rng, x, y));
  const wood = makeTex((x, y) => {
    const plank = x % 8 === 0;
    const g = Math.sin(y * 0.7 + (x >> 3) * 2.1 + Math.sin(y * 0.23) * 2) * 10;
    const b = plank ? 40 : 95 + g + rng.next() * 10;
    return [b, b * 0.66, b * 0.4];
  });
  const steel = makeTex((x, y) => steelAt(rng, x, y));
  const door = doorTex(rng, null);
  const brassDoor = doorTex(rng, [200, 155, 45]);
  const ironDoor = doorTex(rng, [95, 105, 125]);
  const doorFrame = makeTex((x, y) => doorFrameAt(rng, x, y));
  const elevator = makeTex((x, y) => {
    const base = steelAt(rng, x, y);
    const seam = x === 15 || x === 16;
    const button = x >= 23 && x <= 27 && y >= 13 && y <= 17;
    const housing = x >= 22 && x <= 28 && y >= 12 && y <= 18;
    if (button) return [255, 215, 90];
    if (housing) return [30, 32, 36];
    if (seam) return [base[0] * 0.5, base[1] * 0.5, base[2] * 0.5];
    return base;
  });
  const alarmSwitch = makeTex((x, y) => concreteAt(rng, x, y));
  const alarmSwitchOn = alarmSwitch.slice();
  paintSwitch(alarmSwitch, SWITCH_OFF);
  paintSwitch(alarmSwitchOn, SWITCH_ON);
  const floor = makeTex((x, y) => {
    const grout = x % 16 === 0 || y % 16 === 0;
    const b = grout ? 30 : 68 + rng.next() * 16;
    return [b * 0.95, b * 0.92, b * 0.85];
  });
  const ceiling = makeTex((_x, y) => {
    const b = y % 32 === 0 ? 28 : 52 + rng.next() * 14;
    return [b, b, b * 1.02];
  });
  // Built last and from no rng value, so no other texture depends on it.
  const concreteSecret = secretFrom(concrete);
  return { concrete, concreteSecret, wood, steel, door, brassDoor, ironDoor, doorFrame, elevator, alarmSwitch, alarmSwitchOn, floor, ceiling };
}
