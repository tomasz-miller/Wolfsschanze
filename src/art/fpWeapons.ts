import type { WeaponId } from '../sim/types';
import { C } from './palette';
import { Canvas } from './paperdoll';
import type { Sprite } from './paperdoll';

/**
 * First-person weapon sprites (placeholders; final art in Task 15), drawn on the shared palette at FP_W x FP_H and
 * scaled up by the weapon view. The hero wears a brown leather jacket.
 *
 * Every firearm is a set of boxes in one-point perspective (see Rig and aimedRig), held from the hip: low and to the
 * right of the view centre, with the vanishing point on the crosshair. Every line along the gun therefore converges on
 * the crosshair, so the barrel points at the spot the shot hits, and the muzzle stays right of and below it. The gun
 * shows its left side, its top and its rear face. The right hand wraps the raked grip under the rear and its forearm
 * leaves through the bottom edge; long guns get a supporting left hand under the forend.
 */
export const FP_W = 112;
export const FP_H = 48;

/**
 * The centre of the crosshair pixel in sprite space. It depends on how the weapon view places the sprite
 * (render/weaponView.ts: centred, standing on the bottom edge of the view, FP_SCALE = 2 screen pixels per sprite pixel)
 * and on the screen size (render/framebuffer.ts: SCREEN_W = 320, VIEW_H = 160); those modules import this one, so the
 * numbers are repeated here instead of imported:
 *   x = FP_W / 2 + 0.5 / FP_SCALE
 *   y = (VIEW_H / 2 - (VIEW_H - FP_H * FP_SCALE) + 0.5) / FP_SCALE
 * The convergence tests in tests/render/weaponView.test.ts measure the drawn barrels against the real crosshair, so
 * they fail if any of those numbers changes without this pair following.
 */
const VIEW_SCALE = 2;
const VIEW_ROWS = 160;
const AIM_X = FP_W / 2 + 0.5 / VIEW_SCALE;
const AIM_Y = (VIEW_ROWS / 2 - (VIEW_ROWS - FP_H * VIEW_SCALE) + 0.5) / VIEW_SCALE;

export interface FpPoint {
  x: number;
  y: number;
}

export interface FpWeaponFrames {
  idle: Sprite;
  /** Muzzle flash for firearms, a forward thrust for the knife. */
  fire: Sprite;
  /**
   * A line along the barrel of a firearm in the idle frame, in sprite pixels (fractional): two points on the lit top
   * of the slide, shroud or jacket, near the breech and near the muzzle. Extended, it passes through the crosshair.
   * The knife has none.
   */
  axis?: { breech: FpPoint; muzzle: FpPoint };
  /**
   * Sprite columns (inclusive) in which the topmost metal pixel of the idle frame is the barrel's far top edge, with
   * no sight, magazine or hand above it. Tests fit a line to those pixels to check where the drawn barrel points.
   */
  topEdge?: { x0: number; x1: number };
  /** Centre of the muzzle in the idle frame, in sprite pixels: where the flash is born. */
  muzzle?: FpPoint;
}

export type FpWeaponArt = Record<WeaponId, FpWeaponFrames>;

/** Palette indices drawn without lighting (muzzle flash). */
export const FP_FULLBRIGHT: readonly number[] = [C.flashCore, C.flashMid, C.flashEdge];

const SLEEVE = C.belt;
const SLEEVE_LIGHT = C.beltLight;
const CUFF = C.beltLight;

type V2 = readonly [number, number];
/** Gun space: right, up, forward. Right and up are in sprite pixels at the rear plane (forward = 0). */
type V3 = readonly [number, number, number];

function done(cv: Canvas): Sprite {
  return { w: cv.w, h: cv.h, px: cv.px };
}

/** Filled polygon (even-odd, sampled at pixel centres). */
function poly(cv: Canvas, pts: readonly V2[], c: number): void {
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    y0 = Math.min(y0, p[1]);
    y1 = Math.max(y1, p[1]);
  }
  for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
    const yc = y + 0.5;
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      if (a[1] <= yc !== b[1] <= yc) xs.push(a[0] + ((yc - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      for (let x = Math.round(xs[i]!); x < Math.round(xs[i + 1]!); x++) cv.set(x, y, c);
    }
  }
}

function seg(cv: Canvas, a: V2, b: V2, c: number): void {
  cv.line(Math.floor(a[0]), Math.floor(a[1]), Math.floor(b[0]), Math.floor(b[1]), c);
}

/**
 * One-point perspective: (ox, oy) is where gun-space (0, 0, 0) lands, (vx, vy) the vanishing point. A point `t`
 * forward is scaled by 1 / (1 + t) towards the vanishing point, so t = 1 is half size.
 */
class Rig {
  constructor(
    readonly cv: Canvas,
    readonly ox: number,
    readonly oy: number,
    readonly vx: number,
    readonly vy: number,
  ) {}

  p(r: number, u: number, t: number): V2 {
    const s = 1 / (1 + t);
    return [this.vx + (this.ox + r - this.vx) * s, this.vy + (this.oy - u - this.vy) * s];
  }

  quad(a: V3, b: V3, c: V3, d: V3, col: number): void {
    poly(this.cv, [this.p(...a), this.p(...b), this.p(...c), this.p(...d)], col);
  }

  line(a: V3, b: V3, col: number): void {
    seg(this.cv, this.p(...a), this.p(...b), col);
  }

  /** Box showing its left side, top and rear faces. */
  box(r0: number, r1: number, u0: number, u1: number, t0: number, t1: number, side: number, top: number, rear: number): void {
    this.quad([r0, u0, t0], [r0, u1, t0], [r0, u1, t1], [r0, u0, t1], side);
    this.quad([r0, u1, t0], [r1, u1, t0], [r1, u1, t1], [r0, u1, t1], top);
    this.quad([r0, u0, t0], [r1, u0, t0], [r1, u1, t0], [r0, u1, t0], rear);
  }
}

/** Recoil shift of the whole gun in a fire frame, in sprite pixels. */
type Kick = readonly [number, number];
const NO_KICK: Kick = [0, 0];

/**
 * Rig for a firearm that aims at the crosshair: the vanishing point is the crosshair itself, and the rear of the gun
 * sits `off` pixels to the right of it with its underside on row `oy`. Recoil moves the gun, never the vanishing
 * point, so a fire frame still points at the crosshair.
 */
function aimedRig(cv: Canvas, off: number, oy: number, kick: Kick): Rig {
  return new Rig(cv, AIM_X + off + kick[0], oy + kick[1], AIM_X, AIM_Y);
}

interface Drawn {
  sprite: Sprite;
  axis: { breech: FpPoint; muzzle: FpPoint };
  topEdge: { x0: number; x1: number };
  muzzle: FpPoint;
}

/**
 * Aim data for a barrel whose lit top (height `u`) ends at `r1` on the far side and runs clear of sights, magazines
 * and hands from depth `t0` to `t1`: the axis along the middle of that top, the columns the edge covers, and the
 * muzzle centre at gun-space `muzzle`.
 */
function barrelTop(g: Rig, r1: number, u: number, t0: number, t1: number, muzzle: V3): Omit<Drawn, 'sprite'> {
  const b = g.p(r1 / 2, u, t0);
  // The far end of a long barrel is under a pixel wide, so the second axis point stops short of it.
  const m = g.p(r1 / 2, u, t0 + (t1 - t0) * 0.6);
  return {
    axis: { breech: { x: b[0], y: b[1] }, muzzle: { x: m[0], y: m[1] } },
    topEdge: { x0: Math.ceil(g.p(r1, u, t1)[0]) + 1, x1: Math.floor(g.p(r1, u, t0)[0]) - 2 },
    muzzle: { x: g.p(...muzzle)[0], y: g.p(...muzzle)[1] },
  };
}

/**
 * Jacket sleeve from the wrist at (wx, wy) to a point past the sprite edge: lit upper edge, and a lighter turned-back
 * cuff at the wrist end with a dark seam on either side so it reads apart from both skin and sleeve.
 */
function sleeve(cv: Canvas, wx: number, wy: number, ex: number, ey: number, w: number): void {
  const len = Math.hypot(ex - wx, ey - wy);
  const ax = (ex - wx) / len;
  const ay = (ey - wy) / len;
  const h = w / 2;
  const at = (along: number, across: number): V2 => [wx + 0.5 + ax * along - ay * across, wy + 0.5 + ay * along + ax * across];
  poly(cv, [at(3, -h), at(len, -h), at(len, h), at(3, h)], SLEEVE);
  seg(cv, at(5, h - 2.5), at(len, h - 2.5), SLEEVE_LIGHT); // fold catching the light
  poly(cv, [at(-0.5, -h - 1), at(3.5, -h - 1), at(3.5, h + 1), at(-0.5, h + 1)], CUFF);
  seg(cv, at(3.5, -h - 1), at(3.5, h + 1), C.outline);
  seg(cv, at(-0.9, -h - 1), at(-0.9, h + 1), C.outline);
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

const HAND_KEY = {
  s: C.skin,
  l: C.skinLight,
  d: C.skinShadow,
  D: C.skinDeep,
  w: C.wood,
  W: C.woodDark,
  k: C.metalDark,
  o: C.outline,
  c: CUFF,
  j: SLEEVE,
  J: SLEEVE_LIGHT,
};

/**
 * Right hand and forearm on a pistol grip, seen from behind and to the left, as one piece: thumb forward along the
 * frame (top rows), index finger into the guard, three fingers round the front strap, the back of the hand over the
 * backstrap with the grip's heel showing under the little finger, then the wrist, the cuff and the jacket sleeve
 * running off the bottom edge.
 */
const GRIP_HAND = [
  '...lllllllls............',
  '..llllllllllss..........',
  '..sddddddddllss.........',
  'lllssssDslllsssd........',
  'sssssssDssllsssd........',
  '.DDDDDDDsssssssdd.......',
  '.lllsssDsssssssdd.......',
  '.ssssssDssssssddd.......',
  '.DDDDDDDssssssddd.......',
  '..llsssDsssssdddD.......',
  '..sssssDdssssdddD.......',
  '..DDDDDDddsssddD........',
  '...lsssDkdlsssdD........',
  '...ssssdkwdlssdD........',
  '....ddd.kwWoooooooo.....',
  '.........wWoccccccco....',
  '..........ooccccccco....',
  '...........ooooooooooo..',
  '...........jjJjjjjjjjj..',
  '...........jjjJjjjjjjjj.',
  '............jjjJjjjjjjjj',
  '............jjjjJjjjjjjjj',
  '.............jjjjJjjjjjjj',
  '.............jjjjjJjjjjjjj',
  '..............jjjjJjjjjjjj',
  '..............jjjjjJjjjjjjj',
  '...............jjjjJjjjjjjj',
  '...............jjjjjJjjjjjj',
] as const;

/**
 * Draws the grip hand so that its thumb web sits on the backstrap under the rear of the gun, plus the trigger guard
 * in front of the index finger. `u0` is the underside of the frame, `tf` the front strap; `lift` raises the hand
 * that many pixels up the back of the gun.
 */
function gripHand(g: Rig, u0: number, tf: number, lift = 0): void {
  const cv = g.cv;
  const r = g.p(0, u0, tf - 0.25);
  const ax = Math.round(r[0]) - 9;
  const ay = Math.round(r[1]) - 3 - lift;
  // Trigger guard: down from the frame in front of the index finger and back to the grip.
  const ga = g.p(0, u0, tf + 0.13);
  seg(cv, ga, [ga[0], ay + 5], C.metalDark);
  seg(cv, [ga[0] + 1, ay + 6], [ax + 1, ay + 6], C.metalDark);
  cv.map(ax, ay, GRIP_HAND, HAND_KEY);
}

// ---------------------------------------------------------------------------------------------
// Knife: combat knife in the right fist, blade angled forward and to the left; the attack frame thrusts it forward.
// ---------------------------------------------------------------------------------------------

/** The knife was drawn for a 64 px wide sprite; this keeps it where it was on screen. */
const KNIFE_X = (FP_W - 64) / 2;

function knife(stab: boolean): Sprite {
  const cv = new Canvas(FP_W, FP_H);
  // Guard position, blade direction and blade length.
  const [gx, gy] = stab ? [KNIFE_X + 33, 23] : [KNIFE_X + 38, 30];
  const [tx, ty] = stab ? [KNIFE_X + 26, 8] : [KNIFE_X + 22, 14];
  const len = Math.hypot(tx - gx, ty - gy);
  const ax = (tx - gx) / len;
  const ay = (ty - gy) / len;
  const nx = -ay; // towards the upper right (spine side)
  const ny = ax;
  const at = (along: number, across: number): V2 => [gx + 0.5 + ax * along + nx * across, gy + 0.5 + ay * along + ny * across];

  // Handle and hand: four finger bands across the handle, wrist and sleeve to the lower right.
  const wrist = at(-15.5, 2.2);
  sleeve(cv, Math.round(wrist[0]), Math.round(wrist[1]), Math.round(wrist[0] - ax * 30), Math.round(wrist[1] - ay * 30), 9);
  poly(cv, [at(-9, 5.2), at(-9, -1.5), at(-16, -1), at(-16, 5.4)], C.skin); // wrist
  seg(cv, at(-10.5, 5.2), at(-16, 5.2), C.skinShadow);
  poly(cv, [at(0, 1.8), at(0, -1.8), at(-12, -1.8), at(-12, 1.8)], C.woodDark);
  poly(cv, [at(-11, 2), at(-11, -2), at(-13, -2), at(-13, 2)], C.metal); // pommel
  poly(cv, [at(-1.5, 3.5), at(-1.5, -1), at(-10.5, -1), at(-10.5, 5.5), at(-6, 6.5)], C.skin); // back of the hand
  for (let i = 0; i < 4; i++) {
    const s = -1.5 - i * 2.3;
    poly(cv, [at(s, 2.2), at(s, -3.6), at(s - 2.3, -3.6), at(s - 2.3, 2.2)], C.skin);
    seg(cv, at(s - 0.3, 1.5), at(s - 0.3, -3.4), C.skinLight);
    seg(cv, at(s - 2.2, 2), at(s - 2.2, -3.4), C.skinShadow);
  }
  // Thumb across the top of the fingers, next to the guard.
  poly(cv, [at(-1.2, 4), at(-1.2, 0.5), at(-3.6, 0.5), at(-3.6, 4.6)], C.skinLight);
  seg(cv, at(-3.6, 0.5), at(-3.6, 4.4), C.skinShadow);

  // Blade: straight spine with a clip point, belly on the left; lit bevel along the edge.
  poly(cv, [at(1, 2.2), at(len - 6, 2.2), at(len - 3.5, 1.2), at(len, -0.6), at(len - 5, -2.4), at(1, -2.4)], C.metal);
  poly(cv, [at(1, -0.6), at(len, -0.6), at(len - 5, -2.4), at(1, -2.4)], C.metalLight);
  seg(cv, at(2, 0.4), at(len - 7, 0.4), C.metalDark); // fuller
  // Cross-guard.
  poly(cv, [at(-0.6, 5), at(1.4, 5), at(1.4, -5), at(-0.6, -5)], C.metalDark);
  seg(cv, at(1.2, 4.6), at(1.2, -4.6), C.metal);

  cv.outline(C.outline);
  return done(cv);
}

// ---------------------------------------------------------------------------------------------
// Pistol: service semi-automatic in the right hand; flat-topped slide, square muzzle end, trigger guard, raked grip.
// ---------------------------------------------------------------------------------------------

function pistol(fire: boolean): Drawn {
  const cv = new Canvas(FP_W, FP_H);
  const W = 6;
  const H = 7;
  const L = 1.5; // slide length in depth units (1 = the distance from the eye to the rear of the gun)
  const g = aimedRig(cv, 16, 29, fire ? [1, -1] : NO_KICK); // recoil: the gun kicks back and up
  const back = fire ? -0.12 : 0; // the slide travels back

  // Barrel, exposed in front of the slide while it is back.
  g.box(1.8, 4.2, 3, 6, L / 2, L, C.metalDark, C.metal, C.metalDark);
  // Frame under the slide.
  g.box(0.4, W - 0.4, -2.2, 0, 0, L - 0.08, C.metalDark, C.metalDark, C.metalDark);
  // Slide: lit flat top, mid side, dark rear face.
  g.box(0, W, 0, H, back, L + back, C.metal, C.metalLight, C.metalDark);
  g.line([0, 0, back], [0, 0, L + back], C.outline); // separation line between slide and frame
  for (const t of [0.04, 0.1, 0.16]) g.line([0, 1.2, t + back], [0, H - 1.5, t + back], C.metalDark); // grip serrations
  g.quad([0, 3, 0.55 + back], [0, 5.5, 0.55 + back], [0, 5.5, 0.85 + back], [0, 3, 0.85 + back], C.metalDark); // ejection port
  // Sights: rear notch on the rear face, front blade at the muzzle end.
  const rs = g.p(0, H, back);
  cv.rect(Math.round(rs[0]), Math.round(rs[1]) - 1, 2, 1, C.metalDark);
  cv.rect(Math.round(rs[0]) + W - 2, Math.round(rs[1]) - 1, 2, 1, C.metalDark);
  g.box(W / 2 - 0.8, W / 2 + 0.8, H, H + 2.2, L - 0.2 + back, L - 0.05 + back, C.metalDark, C.metalDark, C.metalDark);
  // Hammer spur on the rear face.
  const hm = g.p(W / 2, H * 0.55, back);
  cv.rect(Math.round(hm[0]) - 1, Math.round(hm[1]), 2, 2, C.metal);

  gripHand(g, -2.2, 0.22);
  cv.outline(C.outline);
  if (fire) {
    const m = g.p(W / 2, 4.5, L + 0.25);
    flash(cv, m[0], m[1], 4);
  }
  // The slide top is clear between the rear sight's ears and the front blade.
  return { sprite: done(cv), ...barrelTop(g, W, H, 0.05, L - 0.02, [W / 2, 4.5, L]) };
}

/**
 * Left hand on a long gun: it grips the forend from the near side between depths `t0` and `t1`, the back of the hand
 * against the side of the barrel (side plane `r`, from just under its top edge `uTop` down past `uBot`), the fingers running down and round
 * underneath. The wrist leaves below the barrel into the cuff, and the sleeve runs down and left off the bottom edge.
 */
function wrapHand(g: Rig, r: number, uTop: number, uBot: number, t0: number, t1: number): void {
  const cv = g.cv;
  const low = uBot - 3;
  const a = g.p(r, low, t0);
  const b = g.p(r, low, t1);
  // Wrist and forearm first, the hand goes on top of them.
  const wx = (a[0] + b[0]) / 2 - 1;
  const wy = (a[1] + b[1]) / 2 + 2.5;
  const ex = wx - 13;
  const ey = FP_H + 6;
  poly(cv, [a, b, [b[0] - 2.5, b[1] + 4], [a[0] - 2, a[1] + 4.5]], C.skinShadow);
  sleeve(cv, Math.round(wx), Math.round(wy), Math.round(ex), Math.round(ey), 7);
  // Back of the hand, lit along the knuckles at the top, shaded where it turns under the barrel.
  g.quad([r, uTop - 0.6, t0], [r, uTop - 0.6, t1], [r, low, t1], [r, low, t0], C.skin);
  g.quad([r, uBot - 1, t0], [r, uBot - 1, t1], [r, low, t1], [r, low, t0], C.skinShadow);
  g.line([r, uTop - 0.6, t0], [r, uTop - 0.6, t1], C.skinLight);
  // Gaps between the four fingers.
  for (let i = 1; i < 4; i++) {
    const t = t0 + ((t1 - t0) * i) / 4;
    g.line([r, uTop - 1.6, t], [r, low + 0.5, t], C.skinDeep);
  }
}

// ---------------------------------------------------------------------------------------------
// LMG: slim receiver with a box magazine standing on top, long perforated barrel shroud, wooden stock running back
// past the grip hand; left hand on the shroud.
// ---------------------------------------------------------------------------------------------

function lmg(fire: boolean): Drawn {
  const cv = new Canvas(FP_W, FP_H);
  const W = 6;
  const H = 6.5;
  const R = 0.3; // receiver length in depth units; the shroud runs on from there
  const S = 2.5; // end of the shroud
  const L = 2.75; // muzzle
  const g = aimedRig(cv, 36, 32.5, fire ? [1, 1] : NO_KICK);

  // Muzzle, barrel shroud with cooling holes, front sight.
  g.box(2, 4, 2, 4.5, S, L, C.metalDark, C.metal, C.metalDark);
  g.box(0.5, 5.5, 0.5, 5.8, R, S, C.metal, C.metalLight, C.metalDark);
  for (let t = R + 0.75; t < S - 0.1; t += 0.2) {
    const h = g.p(0.5, 3.2, t);
    cv.set(Math.floor(h[0]), Math.floor(h[1]), C.outline);
  }
  g.box(2.4, 3.6, 5.8, 8, S - 0.12, S - 0.04, C.metalDark, C.metalDark, C.metalDark);

  wrapHand(g, 0.5, 5.8, 0.5, R + 0.04, R + 0.4);

  // Receiver with its lit top and cocking slot.
  g.box(0.4, W - 0.4, -2, 0, 0, R - 0.03, C.metalDark, C.metalDark, C.metalDark);
  g.box(0, W, 0, H, 0, R, C.metal, C.metalLight, C.metalDark);
  g.line([0, 0, 0], [0, 0, R], C.outline);
  g.line([0, 3.4, 0.05], [0, 3.4, R - 0.06], C.metalDark);
  // Box magazine standing on top of the receiver.
  g.box(1.2, W - 1.2, H, H + 8, 0.07, 0.25, C.metal, C.metalLight, C.metalDark);
  g.line([1.2, H + 2.5, 0.07], [1.2, H + 2.5, 0.25], C.metalDark);
  // Wooden stock running back towards the shoulder, past the grip hand.
  g.box(0.8, W - 0.8, -1.5, H - 1, -0.17, 0, C.wood, C.wood, C.woodDark);
  g.line([0.8, H - 1, -0.17], [0.8, H - 1, 0], C.woodDark);

  gripHand(g, -2, 0.2, 2);
  cv.outline(C.outline);
  if (fire) {
    const m = g.p(W / 2, 3.25, L + 0.3);
    flash(cv, m[0], m[1], 4);
  }
  // The shroud top is clear from just ahead of the magazine to just behind the front sight.
  return { sprite: done(cv), ...barrelTop(g, 5.5, 5.8, R + 0.12, S - 0.2, [W / 2, 3.25, L]) };
}

// ---------------------------------------------------------------------------------------------
// HMG: heavy receiver with a feed tray and a brass ammo belt hanging from it, fat ribbed cooling jacket, muzzle
// booster; left hand on the jacket.
// ---------------------------------------------------------------------------------------------

function hmg(fire: boolean): Drawn {
  const cv = new Canvas(FP_W, FP_H);
  const W = 11;
  const H = 10;
  const R = 0.3; // receiver length in depth units
  const J = 2.3; // end of the cooling jacket
  const L = 2.6; // end of the muzzle booster
  const g = aimedRig(cv, 36, 33.8, fire ? [1, 1] : NO_KICK);

  // Muzzle booster and the ribbed cooling jacket, as wide as the receiver.
  g.box(3.5, W - 3.5, 3, 7, J, L, C.metalDark, C.metal, C.metalDark);
  g.box(0.5, W - 0.5, 0.5, 9.5, R, J, C.metal, C.metalLight, C.metalDark);
  // Cooling ribs every three pixels on screen (evenly spaced in depth they would merge towards the muzzle).
  const near = g.p(0.5, 0.5, R)[0];
  const far = g.p(0.5, 0.5, J)[0];
  for (let x = near - 2; x > far + 1; x -= 3) {
    const t = (g.ox + 0.5 - g.vx) / (x - g.vx) - 1;
    g.line([0.5, 0.8, t], [0.5, 9.2, t], C.metalDark);
    g.line([0.5, 9.5, t], [W - 2.5, 9.5, t], C.metal); // stops short of the far edge, which stays a clean line
  }
  g.box(W / 2 - 0.7, W / 2 + 0.7, 9.5, 11.6, J - 0.14, J - 0.06, C.metalDark, C.metalDark, C.metalDark); // front sight

  wrapHand(g, 0.5, 9.5, 0.5, R + 0.04, R + 0.4);

  // Feed tray on the right of the receiver and the belt hanging from it, draped down past the grip hand.
  g.box(W, W + 3.5, 5, 7.5, 0.06, 0.26, C.metalDark, C.metal, C.metalDark);
  const feed = g.p(W + 2, 5, 0.06);
  for (let i = 0; i < 8; i++) {
    // One round per link, a gap between them so the outline separates the cartridges.
    const x = Math.round(feed[0]) - 1 + Math.round(i * 0.9);
    const y = Math.round(feed[1]) + i * 3;
    cv.rect(x, y, 3, 2, C.buckle);
    cv.set(x, y + 1, C.belt);
  }

  // Receiver box with a lit top cover.
  g.box(0.5, W - 0.5, -2, 0, 0, R - 0.02, C.metalDark, C.metalDark, C.metalDark);
  g.box(0, W, 0, H, 0, R, C.metal, C.metalLight, C.metalDark);
  g.line([0, 0, 0], [0, 0, R], C.outline);
  g.line([0, H, 0.15], [W, H, 0.15], C.metal); // top cover hinge
  g.quad([0, 4.5, 0.07], [0, 7.5, 0.07], [0, 7.5, 0.23], [0, 4.5, 0.23], C.outline); // ejection slot
  // Rear face: buffer cap between two spade-grip lugs.
  const cap = g.p(W / 2, H / 2, 0);
  cv.rect(Math.round(cap[0]) - 2, Math.round(cap[1]) - 2, 4, 4, C.metal);
  cv.rect(Math.round(cap[0]) - 1, Math.round(cap[1]) - 1, 2, 2, C.metalDark);

  gripHand(g, -2, 0.2, 3);
  cv.outline(C.outline);
  if (fire) {
    const m = g.p(W / 2, 5, L + 0.3);
    flash(cv, m[0], m[1], 5);
  }
  // The jacket top is clear from the receiver to just behind the front sight.
  return { sprite: done(cv), ...barrelTop(g, W - 0.5, 9.5, R + 0.04, J - 0.2, [W / 2, 5, L]) };
}

function firearm(draw: (fire: boolean) => Drawn): FpWeaponFrames {
  const idle = draw(false);
  return { idle: idle.sprite, fire: draw(true).sprite, axis: idle.axis, topEdge: idle.topEdge, muzzle: idle.muzzle };
}

export function buildFpWeapons(): FpWeaponArt {
  return {
    knife: { idle: knife(false), fire: knife(true) },
    pistol: firearm(pistol),
    lmg: firearm(lmg),
    hmg: firearm(hmg),
  };
}
