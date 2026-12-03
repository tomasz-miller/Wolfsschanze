import type { WeaponId } from '../sim/types';
import { C } from './palette';
import { Canvas } from './paperdoll';
import type { Sprite } from './paperdoll';

/**
 * First-person weapon sprites (placeholders; final art in Task 15). Seen from behind the hero's hands, drawn on the
 * shared palette at FP_W x FP_H and scaled up by the weapon view. The hero wears a brown leather jacket.
 */
export const FP_W = 48;
export const FP_H = 40;

export interface FpWeaponFrames {
  idle: Sprite;
  /** Muzzle flash for firearms, a forward thrust for the knife. */
  fire: Sprite;
}

export type FpWeaponArt = Record<WeaponId, FpWeaponFrames>;

/** Palette indices drawn without lighting (muzzle flash). */
export const FP_FULLBRIGHT: readonly number[] = [C.flashCore, C.flashMid, C.flashEdge];

const SLEEVE = C.belt;
const SLEEVE_LIGHT = C.beltLight;

function done(cv: Canvas): Sprite {
  return { w: cv.w, h: cv.h, px: cv.px };
}

/** Forearm from the bottom edge to the wrist, with a lit upper edge. */
function forearm(cv: Canvas, x0: number, y0: number, x1: number, y1: number): void {
  cv.limb(x0, y0, x1, y1, 7, SLEEVE);
  cv.line(x0 - 2, y0 - 2, x1 - 2, y1 - 2, SLEEVE_LIGHT);
  // Cuff.
  cv.limb(x1, y1, x1 + Math.sign(x0 - x1), y1 + 1, 7, C.woodDark);
}

/** Clenched fist seen from behind: knuckle ridge on top, shadow underneath. */
function fist(cv: Canvas, cx: number, cy: number): void {
  cv.ellipse(cx, cy, 5, 4, C.skin);
  cv.ellipse(cx - 0.5, cy - 1, 4, 2.5, C.skinLight);
  cv.line(Math.round(cx - 3), Math.round(cy + 2), Math.round(cx + 3), Math.round(cy + 2), C.skinShadow);
  for (let i = -3; i <= 3; i += 2) cv.set(Math.round(cx + i), Math.round(cy - 2), C.skinShadow);
}

/** Muzzle flash, painted after the outline so it keeps its own colours. */
function flash(cv: Canvas, cx: number, cy: number, r: number): void {
  cv.ellipse(cx, cy, r, r * 0.8, C.flashEdge);
  cv.line(Math.round(cx - r - 3), Math.round(cy), Math.round(cx + r + 3), Math.round(cy), C.flashEdge);
  cv.line(Math.round(cx), Math.round(cy - r - 3), Math.round(cx), Math.round(cy + r), C.flashEdge);
  cv.line(Math.round(cx - r), Math.round(cy - r), Math.round(cx + r), Math.round(cy + r), C.flashEdge);
  cv.line(Math.round(cx + r), Math.round(cy - r), Math.round(cx - r), Math.round(cy + r), C.flashEdge);
  cv.ellipse(cx, cy, r * 0.65, r * 0.55, C.flashMid);
  cv.ellipse(cx, cy, r * 0.3, r * 0.3, C.flashCore);
}

// ---------------------------------------------------------------------------------------------
// Knife: combat knife in the right fist, point up and to the left; the attack frame thrusts it forward.
// ---------------------------------------------------------------------------------------------

function knife(stab: boolean): Sprite {
  const cv = new Canvas(FP_W, FP_H);
  const [hx, hy] = stab ? [25, 22] : [31, 30];
  forearm(cv, stab ? 33 : 41, 41, hx + 3, hy + 3);
  // Blade: from the guard towards the point, a lit edge and a dark spine.
  const [px, py] = stab ? [21, 3] : [19, 12];
  const [gx, gy] = [hx - 3, hy - 4];
  cv.limb(gx, gy, px, py, 3, C.metal);
  cv.line(gx - 1, gy, px - 1, py + 1, C.metalLight);
  cv.line(gx + 1, gy, px + 1, py, C.metalDark);
  cv.set(px, py - 1, C.metalLight);
  // Cross-guard and pommel.
  cv.limb(gx - 3, gy + 1, gx + 3, gy - 1, 2, C.metalDark);
  fist(cv, hx, hy);
  cv.rect(hx + 3, hy + 1, 2, 2, C.woodDark);
  cv.outline(C.outline);
  return done(cv);
}

// ---------------------------------------------------------------------------------------------
// Pistol: held in the right hand, centred, seen down the slide.
// ---------------------------------------------------------------------------------------------

function pistol(fire: boolean): Sprite {
  const cv = new Canvas(FP_W, FP_H);
  const r = fire ? 2 : 0; // recoil: the gun kicks down
  forearm(cv, 36, 41, 27, 33 + r);
  // Grip (wood) under the fist.
  cv.rect(21, 27 + r, 7, 6, C.wood);
  // Slide, narrowing towards the muzzle.
  for (let y = 12; y <= 27; y++) {
    const half = y < 18 ? 2 : 3;
    cv.rect(24 - half, y + r, half * 2 + 1, 1, C.metalDark);
  }
  cv.line(24, 13 + r, 24, 26 + r, C.metal); // top flat of the slide
  cv.line(23, 18 + r, 23, 26 + r, C.metalLight);
  cv.rect(21, 25 + r, 7, 2, C.metal); // rear of the slide
  cv.set(22, 24 + r, C.metalDark); // rear sight notch
  cv.set(26, 24 + r, C.metalDark);
  cv.set(24, 11 + r, C.metal); // front sight
  fist(cv, 25, 31 + r);
  cv.outline(C.outline);
  if (fire) flash(cv, 24, 7, 5);
  return done(cv);
}

// ---------------------------------------------------------------------------------------------
// LMG: perforated barrel shroud, side magazine to the left, both hands on the gun.
// ---------------------------------------------------------------------------------------------

function lmg(fire: boolean): Sprite {
  const cv = new Canvas(FP_W, FP_H);
  const r = fire ? 1 : 0;
  forearm(cv, 4, 41, 14, 30 + r);
  forearm(cv, 44, 41, 32, 34 + r);
  // Receiver.
  cv.rect(20, 20 + r, 9, 14, C.metalDark);
  cv.rect(22, 20 + r, 2, 14, C.metal);
  // Barrel shroud with cooling holes.
  cv.rect(22, 5 + r, 5, 16, C.metalDark);
  cv.line(23, 5 + r, 23, 20 + r, C.metal);
  for (let y = 7; y <= 18; y += 3) cv.set(25, y + r, C.outline);
  cv.rect(23, 3 + r, 3, 2, C.metal); // muzzle
  cv.set(24, 2 + r, C.metalLight); // front sight
  // Side magazine.
  cv.rect(7, 23 + r, 13, 5, C.metal);
  cv.line(7, 23 + r, 19, 23 + r, C.metalLight);
  cv.line(7, 27 + r, 19, 27 + r, C.metalDark);
  // Rear sight and wooden grip.
  cv.rect(23, 19 + r, 3, 1, C.metalLight);
  cv.rect(28, 31 + r, 5, 5, C.wood);
  fist(cv, 16, 29 + r);
  fist(cv, 30, 34 + r);
  cv.outline(C.outline);
  if (fire) flash(cv, 24, 4, 6);
  return done(cv);
}

// ---------------------------------------------------------------------------------------------
// HMG: heavy water-cooled jacket, wide receiver, brass ammo belt, two-handed spade grips.
// ---------------------------------------------------------------------------------------------

function hmg(fire: boolean): Sprite {
  const cv = new Canvas(FP_W, FP_H);
  const r = fire ? 2 : 0;
  forearm(cv, 6, 41, 15, 34 + r);
  forearm(cv, 42, 41, 33, 34 + r);
  // Ammo belt feeding from the left.
  for (let x = 2; x <= 16; x += 2) {
    const y = 25 + r + Math.round((16 - x) / 6);
    cv.rect(x, y, 2, 4, C.buckle);
    cv.set(x, y, C.beltLight);
    cv.set(x + 1, y + 3, C.belt);
  }
  // Receiver box.
  cv.rect(16, 20 + r, 16, 13, C.metalDark);
  cv.rect(16, 20 + r, 16, 2, C.metal);
  cv.line(17, 22 + r, 17, 32 + r, C.metal);
  // Cooling jacket with ribs, and the muzzle booster.
  cv.rect(20, 8 + r, 8, 13, C.metal);
  cv.line(21, 8 + r, 21, 20 + r, C.metalLight);
  cv.line(27, 8 + r, 27, 20 + r, C.metalDark);
  for (let y = 10; y <= 19; y += 3) cv.line(20, y + r, 27, y + r, C.metalDark);
  cv.rect(22, 5 + r, 4, 3, C.metalDark);
  // Spade grips.
  cv.rect(14, 32 + r, 4, 4, C.woodDark);
  cv.rect(30, 32 + r, 4, 4, C.woodDark);
  fist(cv, 16, 35 + r);
  fist(cv, 32, 35 + r);
  cv.outline(C.outline);
  if (fire) flash(cv, 24, 5, 7);
  return done(cv);
}

export function buildFpWeapons(): FpWeaponArt {
  return {
    knife: { idle: knife(false), fire: knife(true) },
    pistol: { idle: pistol(false), fire: pistol(true) },
    lmg: { idle: lmg(false), fire: lmg(true) },
    hmg: { idle: hmg(false), fire: hmg(true) },
  };
}
