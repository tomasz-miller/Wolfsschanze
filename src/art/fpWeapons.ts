import type { WeaponId } from '../sim/types';
import { C } from './palette';
import { Canvas } from './paperdoll';
import type { Sprite } from './paperdoll';

/**
 * First-person weapon sprites, drawn on the shared palette at FP_W x FP_H and scaled up by the weapon view. The hero
 * has bare hands and wears a brown leather jacket with a knitted cuff.
 *
 * Every firearm is built from boxes in one-point perspective (see Rig and aimedRig), held from the hip: low and to the
 * right of the view centre, with the vanishing point on the crosshair. Every line along the gun therefore converges on
 * the crosshair, so the barrel points at the spot the shot hits, and the muzzle stays right of and below it. The gun
 * shows its left side, its top and its rear face; the light comes from above and a little to the left, so tops are
 * light, sides mid, rear faces and undersides dark. Hands are pixel maps laid over the gun at rig points: the right
 * hand on the grip, and on the long guns the left hand cupped under the forend with its thumb up the near side.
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
  /** Muzzle flash and full recoil for firearms, a forward thrust for the knife. */
  fire: Sprite;
  /**
   * Firearms only: the gun halfway back from the recoil, without the flash. The weapon view shows it in the second
   * half of the fire window.
   */
  recover?: Sprite;
  /**
   * A line along the barrel of a firearm in the idle frame, in sprite pixels (fractional): two points on the lit top
   * of the slide or jacket, near the breech and near the muzzle. Extended, it passes through the crosshair.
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

// Steel ramp, dark to light. MS and MH borrow two neutral greys of the shared palette for the half tones; tests count
// only the three gun-metal colours as metal, so top edges and axis points stay on MD, MM or ML. BK is bakelite.
const MD = C.metalDark;
const MS = C.bootsLight;
const MM = C.metal;
const MH = C.coatLight;
const ML = C.metalLight;
const BK = C.boots;
const INK = C.outline;

type V2 = readonly [number, number];
/** Gun space: right, up, depth. Right and up are in sprite pixels at the rear plane (depth 0). */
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
 * One-point perspective: (ox, oy) is where gun-space (0, 0, 0) lands, (vx, vy) the vanishing point. A point at depth
 * `d` is scaled by 1 - d towards the vanishing point, so equal steps in depth are equal steps on screen (a drawing
 * convention, not a camera: true perspective would squeeze the far half of a long gun into a few pixels). Negative
 * depth comes towards the eye.
 */
class Rig {
  constructor(
    readonly cv: Canvas,
    readonly ox: number,
    readonly oy: number,
    readonly vx: number,
    readonly vy: number,
  ) {}

  p(r: number, u: number, d: number): V2 {
    const s = 1 - d;
    return [this.vx + (this.ox + r - this.vx) * s, this.vy + (this.oy - u - this.vy) * s];
  }

  /** Integer pixel of a gun-space point. */
  at(r: number, u: number, d: number): V2 {
    const q = this.p(r, u, d);
    return [Math.floor(q[0]), Math.floor(q[1])];
  }

  quad(a: V3, b: V3, c: V3, d: V3, col: number): void {
    poly(this.cv, [this.p(...a), this.p(...b), this.p(...c), this.p(...d)], col);
  }

  line(a: V3, b: V3, col: number): void {
    seg(this.cv, this.p(...a), this.p(...b), col);
  }

  dot(r: number, u: number, d: number, col: number): void {
    const q = this.at(r, u, d);
    this.cv.set(q[0], q[1], col);
  }

  /** Part of the side plane at `r`. */
  side(r: number, u0: number, u1: number, d0: number, d1: number, col: number): void {
    this.quad([r, u0, d0], [r, u1, d0], [r, u1, d1], [r, u0, d1], col);
  }

  /** Part of the top plane at `u`. */
  top(u: number, r0: number, r1: number, d0: number, d1: number, col: number): void {
    this.quad([r0, u, d0], [r1, u, d0], [r1, u, d1], [r0, u, d1], col);
  }

  /** Part of the plane facing the eye at depth `d`. */
  rear(d: number, r0: number, r1: number, u0: number, u1: number, col: number): void {
    this.quad([r0, u0, d], [r1, u0, d], [r1, u1, d], [r0, u1, d], col);
  }

  /** Box showing its left side, top and rear faces. */
  box(r0: number, r1: number, u0: number, u1: number, d0: number, d1: number, side: number, top: number, rear: number): void {
    this.side(r0, u0, u1, d0, d1, side);
    this.top(u1, r0, r1, d0, d1, top);
    this.rear(d0, r0, r1, u0, u1, rear);
  }
}

/** Recoil shift of the whole gun, in sprite pixels. */
type Kick = readonly [number, number];
/** Which frame of a firearm is being drawn. */
type Phase = 'idle' | 'fire' | 'recover';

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
 * and hands from depth `d0` to `d1`: the axis along the top at `rAxis`, the columns the edge covers, and the muzzle
 * centre at gun-space `muzzle`.
 *
 * Each gun is laid out so that this far top edge has a simple slope (1/3, 2/5 or 1/2, `period` columns per cycle):
 * its staircase then repeats exactly, and over a whole number of cycles a line fitted to it is parallel to the true
 * edge, which passes through the crosshair. An arbitrary slope makes the fit of a dozen pixels wander by a pixel or two.
 */
function barrelTop(g: Rig, r1: number, rAxis: number, u: number, d0: number, d1: number, period: number, muzzle: V3): Omit<Drawn, 'sprite'> {
  const b = g.p(rAxis, u, d0);
  const m = g.p(rAxis, u, d0 + (d1 - d0) * 0.8);
  const x0 = Math.ceil(g.p(r1, u, d1)[0]) + 1;
  const x1 = Math.floor(g.p(r1, u, d0)[0]) - 2;
  return {
    axis: { breech: { x: b[0], y: b[1] }, muzzle: { x: m[0], y: m[1] } },
    topEdge: { x0, x1: x1 - ((x1 - x0 + 1) % period) },
    muzzle: { x: g.p(...muzzle)[0], y: g.p(...muzzle)[1] },
  };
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

/** Characters of the hand and sleeve pixel maps. */
const HAND_KEY = {
  l: C.skinLight,
  s: C.skin,
  d: C.skinShadow,
  D: C.skinDeep,
  o: INK,
  c: C.smock,
  C: C.smockDark,
  j: C.belt,
  J: C.beltLight,
  W: C.woodDark,
  k: MD,
};


/**
 * Right hand on a pistol grip, seen from behind and a little to the left, with the wrist, the knitted cuff and the
 * jacket sleeve: the thumb lies forward along the frame, the index finger reaches into the trigger guard, three
 * fingertips come round the front strap onto the grip panel, and the back of the hand covers the backstrap.
 */
const GRIP_HAND = [
  '..ll',
  '..slll',
  '...dsll',
  '.d..dsslllsssss',
  '.sd..dsslsssssssd',
  '......DsslsssssssdD',
  '.....llWdslssssssdd',
  '.....ssdWdssssssssdd',
  '.....DDDWdsslsssssdD',
  '......llWWdssssssssdD',
  '......ssdWdssssssssdD',
  '......DDDWdsssssssddD',
  '.......llWdsssssssddD',
  '.......ssdWdssssssdd',
  '.......dDDWdsssssddD',
  '........ddWWdssssddD',
  '.........DkkWdsssddD',
  '..........kkkdsssddD',
  '...........oodsssdddo',
  '............osssssddo',
  '............occccccCCo',
  '............ocCcCcCcCCo',
  '.............oooooooooo',
  '.............jJjjjjjjjjo',
  '.............jjJjjjjjjjjo',
  '..............jjJjjjjjjjjo',
  '..............jjjJjjjjjjjj',
] as const;

/**
 * Left hand under the forend of a long gun, seen from behind: the palm cups the belly of the barrel jacket, the thumb
 * lies forward along its near side, the curled index finger shows under the belly ahead of it, and the wrist comes
 * back towards the lower left. The cuff and sleeve are drawn by `forearm`.
 */
const SUPPORT_HAND = [
  '...ll',
  '..lssd',
  '.lssDd',
  'lsslDsd',
  'ssDsssd',
  'dsssssd',
  '.dsssd',
] as const;

/**
 * Forearm in the jacket sleeve from the wrist (centre `w`, `w0` wide) to `e` (`w1` wide, normally past the bottom
 * edge): a knitted cuff at the wrist, a lit fold along the upper side and a dark one along the lower.
 */
function forearm(cv: Canvas, w: V2, e: V2, w0: number, w1: number): void {
  const len = Math.hypot(e[0] - w[0], e[1] - w[1]);
  const ax = (e[0] - w[0]) / len;
  const ay = (e[1] - w[1]) / len;
  // Across: the side that faces up on screen is negative.
  const flip = ax > 0 ? 1 : -1;
  const at = (along: number, across: number): V2 => {
    const half = (w0 + ((w1 - w0) * along) / len) / 2;
    return [w[0] + ax * along - ay * across * half * flip, w[1] + ay * along + ax * across * half * flip];
  };
  poly(cv, [at(2, -1), at(len, -1), at(len, 1), at(2, 1)], C.belt);
  seg(cv, at(4, -0.45), at(len, -0.5), C.beltLight);
  seg(cv, at(3.5, 0.75), at(len, 0.8), C.leatherDark);
  poly(cv, [at(-0.5, -1.15), at(2.5, -1.15), at(2.5, 1.15), at(-0.5, 1.15)], C.smockDark);
  for (let a = -0.9; a <= 1; a += 0.45) seg(cv, at(0, a), at(2, a), C.smock);
  seg(cv, at(2.6, -1.15), at(2.6, 1.15), INK);
}

/**
 * The right hand on a grip whose near side is the plane `r` and which leaves the frame at height `u` (the underside
 * of the frame, at depth 0); `panel` is the colour of the grip showing between the fingertips and the palm. Placed from
 * the rig, so it follows the recoil.
 */
function gripHand(g: Rig, r: number, u: number, panel: number = C.woodDark): void {
  const h = g.at(r - 0.6, u + 2.5, 0);
  g.cv.map(h[0] - 8, h[1] - 4, GRIP_HAND, { ...HAND_KEY, W: panel });
}

/**
 * The left hand under a forend whose near side is the plane `r` and whose belly is at height `u`, the base of the
 * thumb at depth `d`; the forearm leaves through the bottom edge to the lower left.
 */
function supportHand(g: Rig, r: number, u: number, d: number): void {
  const h = g.at(r, u, d);
  const x = h[0] - 3;
  const y = h[1] - 1;
  forearm(g.cv, [x + 2, y + 7], [x - 12, FP_H + 5], 6.5, 10);
  g.cv.map(x, y, SUPPORT_HAND, HAND_KEY);
}

/**
 * The part of a long gun behind the receiver, drawn on screen from three corners of its section on the rear plane
 * (top near, top far, bottom near, as [right, up]): it runs back and drops, leaving through the bottom edge inside
 * the right edge of the sprite. Lit comb, shaded underside.
 */
function butt(g: Rig, topNear: V2, topFar: V2, bottomNear: V2, body: number, lit: number, shade: number): void {
  const a = g.p(topNear[0], topNear[1], 0);
  const b = g.p(topFar[0], topFar[1], 0);
  const c = g.p(bottomNear[0], bottomNear[1], 0);
  const right = Math.min(FP_W - 4, b[0] + 6);
  const out = FP_H + 1;
  // Comb: back along the top, then down.
  const k: V2 = [right, a[1] + (right - b[0]) * 1.6 + 2];
  poly(g.cv, [a, b, k, [right, out], [c[0] + 5, out], c], body);
  poly(g.cv, [a, b, k, [k[0] - 2.5, k[1] + 1.5], [b[0] - 1.5, b[1] + 1.5], [a[0], a[1] + 1.2]], lit);
  seg(g.cv, [c[0] + 1, c[1]], [c[0] + 6, out], shade);
  seg(g.cv, [c[0] + 2, c[1]], [c[0] + 7, out], shade);
}

// ---------------------------------------------------------------------------------------------
// Knife: fighting knife in the right fist, blade forward and to the left, the thumb laid along the spine of the handle
// up to the guard; the attack frame thrusts it forward.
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

  // Forearm and wrist, coming up from the lower right.
  forearm(cv, at(-16, 1.6), at(-48, 1.6), 8.5, 12);
  poly(cv, [at(-10, 5.4), at(-10, -2.2), at(-17, -2.4), at(-17, 5.4)], C.skin);
  poly(cv, [at(-11, -0.6), at(-11, -2.2), at(-17, -2.4), at(-17, -0.8)], C.skinShadow);
  // Handle and pommel, showing behind the little finger.
  poly(cv, [at(0, 1.8), at(0, -1.8), at(-12, -1.8), at(-12, 1.8)], C.woodDark);
  poly(cv, [at(-11, 1.4), at(-11, -2.4), at(-12.8, -2.2), at(-12.8, 1.2)], MD);
  seg(cv, at(-11.4, -2), at(-11.4, 1), MM);
  // Back of the hand on the spine side, shaded towards the wrist.
  poly(cv, [at(-1.4, 2), at(-2, 5.4), at(-6, 6.8), at(-10.6, 6), at(-10.6, 1.6)], C.skin);
  poly(cv, [at(-8.6, 6.4), at(-10.6, 6), at(-10.6, 1.6), at(-8.6, 1.8)], C.skinShadow);
  // Four fingers wrapped over the handle: lit towards the blade, a dark crease between them, the last joint turning
  // under on the belly side.
  for (let i = 0; i < 4; i++) {
    const s = -1.4 - i * 2.3;
    poly(cv, [at(s, 2.6), at(s, -3.6), at(s - 2.3, -3.6 + (i === 3 ? 0.8 : 0)), at(s - 2.3, 2.6)], C.skin);
    poly(cv, [at(s, -2.4), at(s, -3.6), at(s - 2.3, -3.6 + (i === 3 ? 0.8 : 0)), at(s - 2.3, -2.4)], C.skinShadow);
    seg(cv, at(s - 0.5, 1.8), at(s - 0.5, -2), C.skinLight);
    seg(cv, at(s - 2.3, 2.4), at(s - 2.3, -3.4), C.skinDeep);
    // Knuckle catching the light where the finger leaves the back of the hand.
    const k = at(s - 1, 3.2);
    cv.set(Math.floor(k[0]), Math.floor(k[1]), C.skinLight);
  }
  // Thumb along the spine of the handle up to the guard, with its nail.
  poly(cv, [at(-8, 6.2), at(-1.2, 4.6), at(-0.8, 2.6), at(-7.6, 3.8)], C.skin);
  seg(cv, at(-7.2, 5.6), at(-2, 4.4), C.skinLight);
  seg(cv, at(-7.4, 3.6), at(-1.4, 2.4), C.skinDeep);
  poly(cv, [at(-2.8, 4.6), at(-1.2, 4.4), at(-1, 3.2), at(-2.6, 3.4)], C.skinLight);
  const cut = at(-3.2, 4.2);
  cv.set(Math.floor(cut[0]), Math.floor(cut[1]), C.skinShadow);

  // Blade: straight spine with a clip point, belly on the left; lit bevel along the edge.
  poly(cv, [at(1, 2.2), at(len - 6, 2.2), at(len - 3.5, 1.2), at(len, -0.6), at(len - 5, -2.4), at(1, -2.4)], MM);
  poly(cv, [at(1, -0.6), at(len, -0.6), at(len - 5, -2.4), at(1, -2.4)], ML);
  seg(cv, at(2, 0.4), at(len - 7, 0.4), MD); // fuller
  // Cross-guard.
  poly(cv, [at(-0.6, 5), at(1.4, 5), at(1.4, -5), at(-0.6, -5)], MD);
  seg(cv, at(1.2, 4.6), at(1.2, -4.6), MM);

  cv.outline(INK);
  return done(cv);
}

// ---------------------------------------------------------------------------------------------
// Pistol: service semi-automatic. Slide with a lit flat top, rear serrations, ejection port, hammer and sights; frame
// with a trigger guard; raked grip with a wooden panel.
// ---------------------------------------------------------------------------------------------

function pistol(phase: Phase): Drawn {
  const cv = new Canvas(FP_W, FP_H);
  const W = 7;
  const H = 7 + 1 / 12; // slide height above the frame line; gives the far top edge a slope of 1/3
  const F = 2.5; // frame depth below it
  const L = 0.58; // slide length
  // Recoil: the muzzle flips up and the gun comes back; the slide travels back and is halfway home in `recover`.
  const g = aimedRig(cv, 22, 25, phase === 'fire' ? [1, -1] : phase === 'recover' ? [1, 0] : [0, 0]);
  const back = phase === 'fire' ? -0.09 : phase === 'recover' ? -0.04 : 0;

  // Barrel, standing out of the slide while it is back.
  g.box(2.3, 4.7, 2.4, 5.2, L - 0.12, L + 0.015, MD, MM, MD);
  // Frame under the slide, with the dust cover running forward.
  g.box(0.5, W - 0.5, -F, 0, 0, L - 0.05, MS, MD, MD);
  // Grip: backstrap (rear face) and the wooden panel on the side, raked back towards the heel.
  const heel = -0.08;
  g.quad([0.6, -F, 0], [W - 0.6, -F, 0], [W - 0.6, -13.5, heel], [0.6, -13.5, heel], MD);
  g.quad([0.6, -F, 0], [0.6, -F, 0.16], [0.6, -13.5, 0.16 + heel], [0.6, -13.5, heel], C.wood);
  g.line([0.6, -F, 0.16], [0.6, -13.5, 0.16 + heel], C.woodDark);
  g.line([0.6, -13.5, 0.16 + heel], [0.6, -13.5, heel], MD);
  // Trigger guard and trigger.
  g.line([0.6, -F, 0.36], [0.6, -7.2, 0.33], MD);
  g.line([0.6, -7.2, 0.33], [0.6, -7.6, 0.2], MD);
  g.line([0.6, -F, 0.25], [0.6, -5.5, 0.23], MM);
  // Slide: lit flat top, bevelled upper side, dark rear face.
  g.box(0, W, 0, H, back, L + back, MM, ML, MD);
  g.side(0, H - 1.7, H, back, L + back, MH);
  g.side(0, 0, 1.2, back, L + back, MS);
  g.line([0, 0, back], [0, 0, L + back], INK);
  for (const d of [0.025, 0.055, 0.085]) g.line([0, 1.4, d + back], [0, H - 0.4, d + back], MD); // serrations
  g.top(H, W - 3.2, W - 0.3, 0.2 + back, 0.33 + back, MD); // ejection port
  // Sights: two ears at the rear, a blade at the muzzle end.
  const rs = g.at(0, H, back);
  cv.rect(rs[0], rs[1] - 1, 2, 1, MD);
  cv.rect(rs[0] + W - 2, rs[1] - 1, 2, 1, MD);
  g.box(W / 2 - 0.9, W / 2 + 0.9, H, H + 2.2, L - 0.06 + back, L - 0.02 + back, MD, MD, MD);
  // Rear face: firing-pin plate and the hammer spur standing out of its slot.
  g.rear(back, 1.2, W - 1.2, 0.8, H - 1.2, MS);
  g.rear(back, W / 2 - 1, W / 2 + 1, 1, 4.2, phase === 'idle' ? MM : MD);

  gripHand(g, 0.6, -F);
  cv.outline(INK);
  if (phase === 'fire') {
    const m = g.p(W / 2, 3.8, L + 0.1);
    flash(cv, m[0], m[1], 4);
  }
  // The slide top is clear between the rear sight's ears and the front blade.
  return { sprite: done(cv), ...barrelTop(g, W, W - 2, H, 0.03, L - 0.09, 3, [W / 2, 3.8, L]) };
}

// ---------------------------------------------------------------------------------------------
// LMG: slim receiver with a tall box magazine standing on top, a round barrel jacket with rows of cooling holes, a
// wooden handguard under it, a folded bipod, a flash hider, and a wooden stock running back out of the frame.
// ---------------------------------------------------------------------------------------------

function lmg(phase: Phase): Drawn {
  const cv = new Canvas(FP_W, FP_H);
  const W = 8;
  const H = 9;
  const R = 0.2; // receiver length
  const J = 0.6; // end of the jacket
  const L = 0.7; // muzzle
  const g = aimedRig(cv, 37, 38, phase === 'fire' ? [2, 1] : phase === 'recover' ? [1, 0] : [0, 0]);
  const JR = 1.4; // near side of the jacket
  const JF = W - 1.4; // far side
  const JB = 1.6; // belly
  const JT = 7.95; // top; gives the far top edge a slope of 1/2

  // Barrel beyond the jacket and the flared flash hider.
  g.box(3, 5, 3.4, 6, J, L - 0.035, MD, MM, MD);
  g.box(2.2, 5.8, 2.6, 6.8, L - 0.035, L, MD, MM, MD);
  // Folded bipod: legs lying back under the jacket from the collar, feet turned down.
  g.line([JR, JB - 1, J - 0.03], [JR, JB - 1.4, J - 0.15], MD);
  g.line([JR, JB - 1.4, J - 0.15], [JR, JB - 3, J - 0.15], MM);
  // Jacket: light along the top, dark belly, a row of round cooling holes.
  g.box(JR, JF, JB, JT, R, J, MM, ML, MD);
  g.side(JR, JB, JB + 1.6, R, J, MS);
  for (let d = R + 0.26; d < J - 0.05; d += 2 / (g.ox + JR - g.vx)) g.dot(JR, 5.2, d, INK);
  g.box(JR, JF, JB, JT + 0.6, J - 0.03, J, MD, MM, MD); // collar
  g.box(3.5, 4.5, JT + 0.6, JT + 2.6, J - 0.028, J - 0.008, MD, MD, MD); // front sight
  // Wooden handguard under the jacket.
  g.box(0.8, W - 0.8, -1.2, 2.4, R + 0.015, R + 0.25, C.wood, C.wood, C.woodDark);
  g.side(0.8, -1.2, 0.2, R + 0.015, R + 0.25, C.woodDark);
  // Left hand under the handguard.
  supportHand(g, 0.8, -1.2, R + 0.13);

  // Pistol grip under the rear of the receiver, with the right hand on it.
  g.quad([1.4, -2, 0], [W - 1.4, -2, 0], [W - 1.4, -14, -0.07], [1.4, -14, -0.07], MD);
  g.quad([1.4, -2, 0], [1.4, -2, 0.13], [1.4, -14, 0.06], [1.4, -14, -0.07], C.wood);
  g.line([1.4, -2, 0.13], [1.4, -14, 0.06], C.woodDark);
  g.line([1.4, -2, 0.27], [1.4, -6, 0.25], MD);
  g.line([1.4, -6, 0.25], [1.4, -6.5, 0.15], MD);
  gripHand(g, 1.4, -2);
  // Receiver.
  g.box(0.5, W - 0.5, -2, 0, 0, R, MS, MD, MD);
  g.box(0, W, 0, H, 0, R, MM, ML, MS);
  g.side(0, 0, 1.6, 0, R, MS);
  g.line([0, 0, 0], [0, 0, R], INK);
  g.line([0, 4.6, 0.03], [0, 4.6, R - 0.04], MD); // cocking slot
  g.dot(0, 4.6, R - 0.05, ML); // cocking handle
  // Stock: it leaves the back of the receiver and drops towards the shoulder, out through the bottom edge and over
  // the wrist of the right hand.
  butt(g, [1.2, H - 1.6], [W - 1.2, H - 1.6], [1.2, 0.6], C.wood, C.beltLight, C.woodDark);
  // Box magazine standing on top, leaning a little forward.
  const m0 = 0.045;
  const m1 = 0.16;
  const mh = H + 9.5;
  g.quad([2, H, m0], [2, H, m1], [2, mh, m1 + 0.03], [2, mh, m0 + 0.03], MM);
  g.quad([2, H, m0], [6, H, m0], [6, mh, m0 + 0.03], [2, mh, m0 + 0.03], MS);
  g.quad([2, mh, m0 + 0.03], [6, mh, m0 + 0.03], [6, mh, m1 + 0.03], [2, mh, m1 + 0.03], ML);
  g.line([2, H + 0.5, m1 - 0.03], [2, mh - 0.5, m1], MH);

  cv.outline(INK);
  if (phase === 'fire') {
    const m = g.p(W / 2, 4.7, L + 0.07);
    flash(cv, m[0], m[1], 4);
  }
  // The jacket top is clear from ahead of the magazine to the collar.
  return { sprite: done(cv), ...barrelTop(g, JF, 5.6, JT, R + 0.03, J - 0.05, 2, [W / 2, 4.7, L]) };
}

// ---------------------------------------------------------------------------------------------
// HMG: belt-fed, all metal, after the MG 42: angular stamped receiver with a raised hinged feed cover, a long square
// barrel jacket with a row of oval cooling slots, a ringed muzzle booster with a cone, a bipod folded back under the
// jacket, a steeply raked grip, and the brass belt hanging from the feed on the left.
// ---------------------------------------------------------------------------------------------

function hmg(phase: Phase): Drawn {
  const cv = new Canvas(FP_W, FP_H);
  const W = 9;
  const H = 14;
  const R = 0.2; // receiver length
  const J = 0.64; // end of the jacket
  const L = 0.72; // muzzle
  const g = aimedRig(cv, 39, 39.85, phase === 'fire' ? [1, 1] : phase === 'recover' ? [1, 0] : [0, 0]);
  const JR = 1.5; // near side of the jacket
  const JF = W - 1.5; // far side
  const JB = 2.5; // belly
  const JT = 13; // top; gives the far top edge a slope of 2/5

  // Muzzle: cone, then the ringed booster.
  g.box(3.6, 5.4, 6, 9, J + 0.045, L, MD, MM, MD);
  g.box(2.4, 6.6, 4.6, 10.6, J, J + 0.05, MM, ML, MD);
  g.line([2.4, 4.6, J + 0.025], [2.4, 10.6, J + 0.025], MD);
  // Bipod folded back under the jacket: yoke near the muzzle, legs, feet turned down.
  g.line([JR, JB, J - 0.03], [JR, JB - 1.6, J - 0.05], MD);
  g.line([JR, JB - 1.6, J - 0.05], [JR, JB - 1.8, J - 0.2], MD);
  g.line([JR, JB - 1.8, J - 0.2], [JR, JB - 4, J - 0.2], MM);
  // Jacket: square section, lit top, dark belly.
  g.box(JR, JF, JB, JT, R, J, MM, ML, MD);
  g.side(JR, JB, JB + 2.4, R, J, MS);
  // Oval cooling slots along the side, three pixels apart: two dark pixels each, over a lit lower lip.
  const px = 1 / (g.ox + JR - g.vx); // depth of one pixel along the near side
  for (let d = R + 2.5 * px; d < J - 0.05; d += 3 * px) {
    const q = g.at(JR, 8.4, d);
    cv.rect(q[0] - 1, q[1], 2, 1, INK);
    cv.rect(q[0] - 1, q[1] + 1, 2, 1, MH);
  }
  g.box(4, 5, JT, JT + 2, R + 0.02, R + 0.04, MD, MD, MD); // sight post at the receiver end of the jacket
  // Left hand under the jacket.
  supportHand(g, JR, JB, 0.33);

  // Pistol grip, steeply raked, the rounded trigger guard, and the right hand.
  g.quad([1.6, -1.5, 0], [W - 1.6, -1.5, 0], [W - 1.6, -14, -0.09], [1.6, -14, -0.09], BK);
  g.quad([1.6, -1.5, 0], [1.6, -1.5, 0.11], [1.6, -14, 0.02], [1.6, -14, -0.09], MS);
  g.line([1.6, -1.5, 0.11], [1.6, -14, 0.02], BK);
  g.line([1.6, -1.5, 0.25], [1.6, -5, 0.24], MD);
  g.line([1.6, -5, 0.24], [1.6, -6.2, 0.2], MD);
  g.line([1.6, -6.2, 0.2], [1.6, -6.2, 0.13], MD);
  gripHand(g, 1.6, -1.5, BK);
  // Receiver: flat stamped sides, lower body stepping in.
  g.box(1, W - 1, -1.5, 0, 0, R, MS, MD, MD);
  g.box(0, W, 0, H, 0, R, MM, ML, MS);
  g.side(0, 0, 2, 0, R, MS);
  g.line([0, 0, 0], [0, 0, R], INK);
  // The buffer housing running back out of the frame towards the stock.
  butt(g, [2, H - 4], [W - 2, H - 4], [2, 1.5], MM, MH, MD);
  // Rear sight leaf on the receiver top.
  g.box(3.6, 5.4, H, H + 2, 0.015, 0.035, MD, MM, MD);
  // Feed cover: raised, hinged at the front.
  g.box(0, W, H, H + 2.6, 0.06, R + 0.015, MH, ML, MD);
  g.line([0, H, 0.06], [0, H, R + 0.015], MD);
  // Feed opening on the left under the cover.
  g.side(0, H - 5.4, H - 1.2, 0.06, 0.16, INK);
  // Belt: out of the feed and straight down past the trigger guard, one cartridge per link. Each round lies along
  // the gun, bullet forward: lit brass on top, a shaded underside, a dark gap to the next.
  for (let i = 0; i < 10; i++) {
    const b = g.at(-Math.min(1.5, 0.5 + i * 0.5), H - 2.6, 0.07);
    const y = b[1] + i * 3;
    cv.rect(b[0] - 3, y, 4, 1, C.buckle);
    cv.rect(b[0] - 3, y + 1, 4, 1, C.brassDark);
    cv.set(b[0] - 4, y - 1, C.buckle);
    cv.set(b[0] - 4, y, C.brassDark);
    cv.set(b[0] - 5, y - 1, MM);
    cv.rect(b[0] - 3, y + 2, 4, 1, INK);
  }

  cv.outline(INK);
  if (phase === 'fire') {
    const m = g.p(W / 2, 7.5, L + 0.07);
    flash(cv, m[0], m[1], 5);
  }
  // The jacket top is clear from the sight post to the booster.
  return { sprite: done(cv), ...barrelTop(g, JF, 6, JT, R + 0.14, J - 0.02, 5, [W / 2, 7.5, L]) };
}

function firearm(draw: (phase: Phase) => Drawn): FpWeaponFrames {
  const idle = draw('idle');
  return {
    idle: idle.sprite,
    fire: draw('fire').sprite,
    recover: draw('recover').sprite,
    axis: idle.axis,
    topEdge: idle.topEdge,
    muzzle: idle.muzzle,
  };
}

export function buildFpWeapons(): FpWeaponArt {
  return {
    knife: { idle: knife(false), fire: knife(true) },
    pistol: firearm(pistol),
    lmg: firearm(lmg),
    hmg: firearm(hmg),
  };
}
