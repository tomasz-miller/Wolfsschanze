import { createRng } from '../core/rng';
import type { Rng } from '../core/rng';
import type { WallTex } from '../level/types';
import { TEX } from './framebuffer';

export type Texture = Float32Array;
export type TextureSet = Record<WallTex | 'doorFrame' | 'floor' | 'ceiling', Texture>;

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
  const alarmSwitch = makeTex((x, y) => {
    const box = x >= 8 && x <= 23 && y >= 8 && y <= 23;
    if (!box) return concreteAt(rng, x, y);
    const edge = x === 8 || x === 23 || y === 8 || y === 23;
    // lever: diagonal from the box centre towards the upper right
    const lever = x >= 16 && x <= 21 && Math.abs(16 - y - (x - 16)) <= 0 && y >= 10;
    if (lever) return [225, 205, 200];
    const b = edge ? 90 : 150 + rng.next() * 14;
    return [b, b * 0.16, b * 0.14];
  });
  const floor = makeTex((x, y) => {
    const grout = x % 16 === 0 || y % 16 === 0;
    const b = grout ? 30 : 68 + rng.next() * 16;
    return [b * 0.95, b * 0.92, b * 0.85];
  });
  const ceiling = makeTex((_x, y) => {
    const b = y % 32 === 0 ? 28 : 52 + rng.next() * 14;
    return [b, b, b * 1.02];
  });
  return { concrete, wood, steel, door, brassDoor, ironDoor, doorFrame, elevator, alarmSwitch, floor, ceiling };
}
