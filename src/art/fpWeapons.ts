import type { WeaponId } from '../sim/types';
import { C } from './palette';
import { Canvas } from './paperdoll';
import type { Sprite } from './paperdoll';

/**
 * First-person weapon sprites, drawn on the shared palette at FP_W x FP_H and scaled up by the weapon view. The hero
 * has bare hands and wears a brown leather jacket with a knitted cuff.
 *
 * The sprite is as wide as the view (FP_W x FP_SCALE = SCREEN_W). Every firearm is held from the hip, low and to the
 * right of the view centre, and drawn so that the top line of its barrel passes through the crosshair: the barrel
 * points at the spot the shot hits, and the muzzle stays right of and below it. The light comes from above and a
 * little to the left, so tops are light, sides mid, undersides dark.
 *
 * The pistol is built from boxes in one-point perspective with the vanishing point on the crosshair (Rig, aimedRig)
 * and shows its left side, top and rear face. The two long guns are drawn as a left side profile laid along a line
 * through the crosshair (Profile), from the muzzle to the butt. Hands are pixel maps laid over the gun: the right hand
 * on the grip, and on the long guns the left hand holding the forend from below.
 */
export const FP_W = 160;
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
 * The gun is laid out so that this far top edge has a simple slope (1/3 for the pistol, `period` columns per cycle):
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
 * The long guns are not built in the one-point rig: a gun that long, held that close, would taper to nothing. They are
 * drawn as a left side profile laid along a line through the crosshair, which is the top of the receiver and of the
 * barrel jacket: `s` runs forward from the rear of the receiver along that line, `v` down from it, at right angles.
 * Heights shrink a little towards the muzzle (`TAPER`), so the gun still recedes. The line has a simple slope
 * (`rise`/`run`, see barrelTop), and recoil slides the gun back along it, so every frame points at the crosshair.
 */
const TAPER = 0.2;
/** A point of a profile: [forward along the top line, down from it]. */
type SV = readonly [number, number];

class Profile {
  readonly slope: number;
  private readonly cx: number;
  private readonly sy: number;
  private readonly ox: number;
  private readonly oy: number;

  /**
   * `reach` is the distance in pixels from the crosshair to the muzzle; `len` is the muzzle's `s`, and `unit` the
   * size of one step of `s` or `v` in pixels at the rear; `kick` pixels of recoil.
   */
  constructor(
    readonly cv: Canvas,
    rise: number,
    run: number,
    reach: number,
    readonly len: number,
    private readonly unit: number,
    kick: number,
  ) {
    const h = Math.hypot(rise, run);
    this.slope = rise / run;
    this.cx = run / h;
    this.sy = rise / h;
    this.ox = AIM_X + (reach + len * unit + kick) * this.cx;
    this.oy = AIM_Y + (reach + len * unit + kick) * this.sy;
  }

  p(s: number, v: number): V2 {
    const a = s * this.unit;
    const k = v * this.unit * (1 - (TAPER * Math.max(s, 0)) / this.len);
    return [this.ox - this.cx * a - this.sy * k, this.oy - this.sy * a + this.cx * k];
  }

  at(s: number, v: number): V2 {
    const q = this.p(s, v);
    return [Math.floor(q[0]), Math.floor(q[1])];
  }

  poly(pts: readonly SV[], col: number): void {
    poly(this.cv, pts.map((q) => this.p(q[0], q[1])), col);
  }

  /** The strip between `s0` and `s1`, from `v0` down to `v1`. */
  band(s0: number, s1: number, v0: number, v1: number, col: number): void {
    this.poly([[s0, v0], [s1, v0], [s1, v1], [s0, v1]], col);
  }

  line(a: SV, b: SV, col: number): void {
    seg(this.cv, this.p(a[0], a[1]), this.p(b[0], b[1]), col);
  }

  dot(s: number, v: number, col: number): void {
    const q = this.at(s, v);
    this.cv.set(q[0], q[1], col);
  }

  /**
   * Aim data: the top line is clear of sights and hands from `s0` to `s1`, the bore leaves the muzzle `bore` below it.
   * The axis points sit in the top row of pixels, so they are on metal and half a pixel under the true line.
   */
  aim(s0: number, s1: number, period: number, bore: number): Omit<Drawn, 'sprite'> {
    const x0 = Math.ceil(this.p(s1, 0)[0]) + 1;
    const far = Math.floor(this.p(s0, 0)[0]) - 1;
    const x1 = far - ((far - x0 + 1) % period);
    const on = (x: number): FpPoint => ({ x: x + 0.5, y: AIM_Y + (x + 0.5 - AIM_X) * this.slope + 0.5 });
    const m = this.p(this.len, bore);
    return { axis: { breech: on(x1), muzzle: on(x0 + 2) }, topEdge: { x0, x1 }, muzzle: { x: m[0], y: m[1] } };
  }
}

/**
 * Left hand holding the forend of a long gun from below and from the near side, its back to the eye: four knuckles in
 * a row along the underside with the fingers going under the gun, the thumb up the near side at the rear, the back of
 * the hand narrowing to the wrist. Drawn for a level forend; `supportHand` shears it to the gun's slope.
 */
const SUPPORT_HAND = [
  '...........ll',
  '..........lssd',
  '.l..l..l..sssd',
  'lsDlsDlsDlsssd',
  'ssDssDssDssssd',
  'dssdssdssssssd',
  '.dsssssssssssd',
  '..dssssssssdd',
  '...ddssssssd',
  '....dsssssd',
] as const;

/**
 * The left hand under a forend, its first knuckle at profile point (`s`, `v`) on the underside; the wrist runs into
 * the cuff and the sleeve, which leaves through the bottom edge.
 */
function supportHand(g: Profile, s: number, v: number): void {
  const h = g.at(s, v);
  const x0 = h[0];
  const y0 = h[1] - 2;
  const drop = (i: number): number => Math.floor(i * g.slope);
  forearm(g.cv, [x0 + 7.5, y0 + 10 + drop(7)], [x0 - 4, FP_H + 6], 7, 10.5);
  SUPPORT_HAND.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const c = HAND_KEY[row[i] as keyof typeof HAND_KEY];
      if (c !== undefined) g.cv.set(x0 + i, y0 + j + drop(i), c);
    }
  });
}

/**
 * Right hand on the pistol grip of a long gun, seen from the left: the thumb lies forward across the near side under
 * the receiver, three fingertips come round the front strap onto the panel, the tip of the index finger shows in the
 * guard, and the web and heel of the hand stand behind the backstrap. '.' leaves the grip showing.
 */
const TRIGGER_HAND = [
  '...........sss',
  '....llllllsssd',
  'l...ssssssssssd',
  'sd..DDDDDddsssd',
  '...llls...dsssd',
  '...sssd...dsssd',
  '...llls...dssd',
  '...sssd...dssd',
  '....llls..dssd',
  '....sssd..dssd',
  '.....ddd.ddssd',
  '.........dsssd',
] as const;

/** Where the right wrist sits for a grip whose front strap meets the frame at profile point (`s`, `v`). */
function rightWrist(g: Profile, s: number, v: number): V2 {
  const h = g.at(s, v);
  return [h[0] + 7.5, h[1] + 10.5];
}

/** The right forearm: back from the wrist and down, under the stock, so it is drawn before the gun. */
function rightSleeve(g: Profile, s: number, v: number): void {
  const w = rightWrist(g, s, v);
  forearm(g.cv, w, [w[0] + 11, FP_H + 7], 6.5, 10);
}

/** The right hand on a grip whose front strap meets the frame at profile point (`s`, `v`). */
function triggerHand(g: Profile, s: number, v: number): void {
  const h = g.at(s, v);
  g.cv.map(h[0] - 4, h[1] - 1, TRIGGER_HAND, HAND_KEY);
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
// LMG, after the MP 44: stamped receiver with the rear sight block on top, handguard with vent holes, gas tube over the
// stepped barrel, hooded front sight, long curved magazine below the receiver ahead of the raked grip, wooden stock.
// ---------------------------------------------------------------------------------------------

function lmg(phase: Phase): Drawn {
  const cv = new Canvas(FP_W, FP_H);
  const LEN = 54;
  const g = new Profile(cv, 1, 3, 9, LEN, 0.92, phase === 'fire' ? 2 : phase === 'recover' ? 1 : 0);

  rightSleeve(g, 9.6, 7.4);
  // Wooden stock: straight comb, belly running down to the toe of the butt plate; then the receiver's end cap.
  g.poly([[-3, 0.3], [-17, 1], [-17, 12.6], [-3, 6.4]], C.wood);
  g.poly([[-3, 0.3], [-17, 1], [-17, 2.3], [-3, 1.6]], C.beltLight);
  g.poly([[-3, 5], [-17, 10.6], [-17, 12.6], [-3, 6.4]], C.woodDark);
  g.line([-17, 1], [-17, 12.6], MD);
  g.band(-3, 0, 0.2, 6.4, MM);
  g.band(-3, 0, 0.2, 1.2, ML);
  g.line([-3, 0.2], [-3, 6.4], MD);
  // Barrel with its muzzle nut, under the gas tube.
  g.band(37, LEN, 3.3, 5.5, MD);
  g.line([37, 3.3], [LEN, 3.3], MM);
  g.band(LEN - 2.2, LEN, 3, 5.8, MM);
  g.line([LEN - 2.2, 5.8], [LEN, 5.8], MD);
  // Gas tube and its plug.
  g.band(40, 50.6, 0, 2.5, MM);
  g.band(40, 50.6, 0, 1.1, ML);
  g.line([40, 2.5], [50.6, 2.5], MD);
  g.band(50.6, 51.4, 0.5, 2.1, MD);
  // Front sight: a hood on a block.
  g.band(47.4, 49.6, -3.2, 0, MD);
  g.line([47.4, -3.2], [49.6, -3.2], MM);
  g.dot(48.5, -1.6, INK);
  // Gas block.
  g.band(37, 40, 0, 6.2, MS);
  g.band(37, 40, 0, 1.1, ML);
  g.line([37, 0.4], [37, 6.2], MD);
  g.line([40, 2.5], [40, 6.2], MD);
  // Handguard: stamped steel, a pressed groove and a row of vent holes.
  g.band(24, 37, 0, 6.6, MM);
  g.band(24, 37, 0, 1.2, ML);
  g.band(24, 37, 1.2, 2.2, MH);
  g.band(24, 37, 5, 6.6, MS);
  g.line([24, 6.6], [37, 6.6], MD);
  g.line([25, 2.6], [36, 2.6], MD);
  for (let s = 26.2; s < 36; s += 2.4) g.dot(s, 3.9, INK);
  // Magazine: long, curved forward, ribbed.
  const magRear: SV[] = [[15.8, 9], [16.2, 13.5], [17.4, 18.5], [19.4, 23.5]];
  const magFront: SV[] = [[24.2, 22.4], [22.4, 17.4], [21.2, 13], [20.8, 9]];
  g.poly([...magRear, ...magFront], MS);
  for (let i = 0; i + 1 < magRear.length; i++) g.line(magRear[i]!, magRear[i + 1]!, MD);
  for (let i = 0; i + 1 < magFront.length; i++) g.line(magFront[i]!, magFront[i + 1]!, MM);
  g.line([18.3, 9.5], [19, 14], MD);
  g.line([19, 14], [20.2, 18.4], MD);
  g.line([20.2, 18.4], [21.8, 22.6], MD);
  g.line(magRear[3]!, magFront[0]!, MM);
  // Grip, raked back, with its panel.
  g.poly([[9.6, 7.2], [3.2, 7.2], [0.2, 19], [6, 20], [8.4, 12]], C.woodDark);
  g.line([8.6, 8], [6.2, 19.5], C.wood);
  g.line([3.2, 7.2], [0.2, 19], MD);
  // Trigger guard and trigger.
  g.line([15, 7.2], [14.4, 10.8], MD);
  g.line([14.4, 10.8], [10.4, 11.2], MD);
  g.line([10.4, 11.2], [9.6, 8], MD);
  g.line([12.4, 7.2], [12, 9.6], MM);
  // Lower receiver and the magazine well.
  g.poly([[0, 4.2], [15, 4.2], [15, 7.4], [2, 7.4], [0, 6.4]], MS);
  g.line([1, 7.4], [15, 7.4], MD);
  g.band(15, 21.4, 4.2, 9.4, MS);
  g.line([15, 4.4], [15, 9.4], MD);
  g.line([16, 5.8], [20.6, 5.8], MD);
  g.line([16, 7.6], [20.6, 7.6], MD);
  g.line([15, 9.4], [21.4, 9.4], MD);
  g.dot(13.6, 5.8, MD); // selector
  // Upper receiver: lit top, ejection port, cocking slot and handle.
  g.band(0, 24, 0, 4.2, MM);
  g.band(0, 24, 0, 1.2, ML);
  g.band(0, 24, 1.2, 2.1, MH);
  g.line([0, 4.2], [24, 4.2], MD);
  g.band(10.5, 15.5, 1.7, 3.1, MD);
  g.line([16.5, 2.4], [23.4, 2.4], MD);
  g.dot(21.5, 2.4, ML);
  g.line([24, 0.4], [24, 6.6], MD);
  // Rear sight block on top, its ramp falling forward.
  g.poly([[17, 0], [17, -2.2], [18.4, -3], [20, -3], [22.6, 0]], MD);
  g.line([18.4, -3], [20, -3], MM);
  g.line([20, -3], [22.6, -0.4], MM);

  supportHand(g, 40, 6.4);
  triggerHand(g, 9.6, 7.4);

  cv.outline(INK);
  if (phase === 'fire') {
    const m = g.p(LEN + 4, 4.4);
    flash(cv, m[0], m[1], 4);
  }
  // The top line is clear from ahead of the rear sight to the front sight.
  return { sprite: done(cv), ...g.aim(23.4, 46.8, 3, 4.4) };
}

// ---------------------------------------------------------------------------------------------
// HMG, after the MG 42: long square barrel jacket with a row of oval cooling slots and a round hole in front, ringed
// muzzle booster with its cone, front sight post, rear sight on the jacket, raised hinged feed cover, the brass belt
// hanging from the feed on the near side, bipod folded back under the jacket, raked grip, black stock. All metal.
// ---------------------------------------------------------------------------------------------

function hmg(phase: Phase): Drawn {
  const cv = new Canvas(FP_W, FP_H);
  const LEN = 61;
  const JR = 24; // the jacket starts here
  const JF = 54.5; // and ends at the booster
  const JH = 8.4; // its height
  const RH = 8.8; // height of the receiver
  const g = new Profile(cv, 1, 3, 8.5, LEN, 1, phase === 'fire' ? 2 : phase === 'recover' ? 1 : 0);

  rightSleeve(g, 13.8, RH + 2);
  // Stock: black, flaring down to the butt, behind the buffer housing.
  g.poly([[-2.5, 1], [-7, 0.8], [-10, -0.6], [-10, 14], [-7, 9], [-2.5, 7.4]], BK);
  g.line([-2.5, 1], [-7, 0.8], MS);
  g.line([-7, 0.8], [-10, -0.6], MS);
  g.line([-10, -0.6], [-10, 14], MS);
  g.band(-2.5, 0, 0.6, RH - 0.8, MM);
  g.band(-2.5, 0, 0.6, 1.6, ML);
  g.line([-2.5, 0.6], [-2.5, RH - 0.8], MD);
  g.line([-1.2, 1.6], [-1.2, RH - 0.8], MD);
  // Muzzle: the flared cone, then the ringed booster.
  g.poly([[57.5, 3.2], [LEN, 2.2], [LEN, 6.4], [57.5, 5.4]], MD);
  g.line([57.5, 3.2], [LEN, 2.2], MM);
  g.band(JF, 57.5, 0.3, JH - 0.3, MM);
  g.band(JF, 57.5, 0.3, 1.4, ML);
  for (const s of [JF + 0.2, JF + 1.4, JF + 2.6]) g.line([s, 1.4], [s, JH - 0.3], MD);
  // Bipod folded back under the jacket: yoke at the front, two legs, feet.
  g.band(50.6, 53, JH, JH + 1.8, MD);
  g.band(42, 52, JH + 0.6, JH + 2.4, MD);
  g.line([42, JH + 0.8], [52, JH + 0.8], MM);
  g.band(40.6, 42.2, JH + 0.2, JH + 4, MM);
  g.line([40.6, JH + 4], [42.2, JH + 4], MD);
  // Jacket: lit top, dark belly.
  g.band(JR, JF, 0, JH, MM);
  g.band(JR, JF, 0, 1.3, ML);
  g.band(JR, JF, JH - 1.8, JH, MD);
  g.line([JR, JH], [JF, JH], MD);
  // Six oval slots and the round hole in front of them, each over a lit lower lip.
  for (let i = 0; i < 6; i++) {
    const q = g.at(32 + i * 3.8, 3.2);
    cv.rect(q[0], q[1], 3, 2, INK);
    cv.rect(q[0], q[1] + 2, 3, 1, MH);
  }
  const hole = g.at(53.6, 3.4);
  cv.rect(hole[0], hole[1], 2, 2, INK);
  // Front sight post and the rear sight: a base on the jacket and the raised leaf.
  g.band(52.6, 53.7, -3, 0, MD);
  g.band(24.6, 28.6, -1, 0, MD);
  g.band(25, 26.2, -3.4, -1, MD);
  g.line([26.2, -2.2], [28.6, -1], MM);
  // Grip, steeply raked, and the rounded trigger guard.
  g.poly([[8, RH + 1.8], [13.8, RH + 1.8], [11.6, RH + 13.6], [5.2, RH + 13], [7, RH + 6]], BK);
  g.line([13, RH + 2.6], [10.8, RH + 13.2], MS);
  g.line([17.4, RH + 1.8], [16.8, RH + 5.2], MD);
  g.line([16.8, RH + 5.2], [13.6, RH + 5.6], MD);
  g.line([15, RH + 1.8], [14.6, RH + 4.2], MM);
  g.poly([[7, RH - 0.2], [18.4, RH - 0.2], [17.6, RH + 2], [7.4, RH + 2]], MM);
  g.line([7.4, RH + 2], [17.6, RH + 2], MD);
  // Receiver: flat stamped sides.
  g.band(0, JR, 0, RH, MM);
  g.band(0, 14, 0, 1.2, ML);
  g.band(0, JR, RH - 1.8, RH, MD);
  g.line([0, RH], [JR, RH], MD);
  g.line([JR, 0.4], [JR, RH], MD);
  for (const s of [3, 8, 13]) g.dot(s, 4.4, MD);
  // Top cover sloping up to the raised feed cover, hinged at the front.
  g.poly([[2.5, 0], [14, -1.6], [14, 0]], MM);
  g.line([2.5, 0], [14, -1.6], ML);
  g.poly([[14, 0.8], [14.4, -2.4], [23.6, -2.4], [24.4, 0.8]], MM);
  g.line([14.4, -2.4], [23.6, -2.4], ML);
  g.line([14, 0.8], [24.4, 0.8], MD);
  // Feed opening on the near side under the cover.
  g.band(17.4, 23.4, 1.4, 4.4, INK);
  g.line([17.4, 4.6], [23.4, 4.6], ML);
  // Belt: out of the feed and down past the guard. Every round lies along the gun, bullet forward: lit brass on top,
  // a shaded underside, a dark gap to the next.
  const b = g.at(20.6, 3.2);
  for (let i = 0; b[1] + i * 3 < FP_H + 2; i++) {
    const x = b[0] - Math.min(i, 2);
    const y = b[1] + i * 3;
    cv.rect(x - 3, y - 1, 6, 4, INK);
    cv.rect(x - 2, y - 1, 2, 1, C.buckle);
    cv.rect(x - 2, y, 2, 1, C.brassDark);
    cv.rect(x, y, 3, 1, C.buckle);
    cv.rect(x, y + 1, 3, 1, C.brassDark);
    cv.set(x - 3, y - 1, MM);
    cv.set(x - 4, y - 2, MM);
  }

  supportHand(g, 40.5, JH);
  triggerHand(g, 13.8, RH + 2);

  cv.outline(INK);
  if (phase === 'fire') {
    const m = g.p(LEN + 4, 4.2);
    flash(cv, m[0], m[1], 5);
  }
  // The jacket top is clear from the rear sight to the front sight.
  return { sprite: done(cv), ...g.aim(29.4, 51.8, 3, 4.2) };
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
