import type { WeaponId } from '../sim/types';
import { C } from './palette';
import { Canvas } from './paperdoll';
import type { Sprite } from './paperdoll';

/**
 * First-person weapon sprites (placeholders; final art in Task 15), drawn on the shared palette at FP_W x FP_H and
 * scaled up by the weapon view. The hero wears a brown leather jacket.
 *
 * Every firearm is a set of boxes in one-point perspective (see Rig and aimedRig): the gun is held low and to the
 * right and runs up and forward into the scene, so that its front sight ends on the aim column, a few pixels below the
 * crosshair, where the shot goes. It shows its left side, its top and its rear face. The right hand wraps the raked
 * grip under the rear and its forearm leaves through the bottom edge; long guns get a supporting left hand.
 */
export const FP_W = 64;
export const FP_H = 48;

/**
 * Where the crosshair falls in sprite space: the weapon view puts the sight column (AIM_X) on the screen centre, and
 * with the sprite standing on the view's bottom edge the view centre maps to row
 * (VIEW_H / 2 - (VIEW_H - FP_H * FP_SCALE)) / FP_SCALE = 8.
 */
const AIM_X = FP_W / 2 + 0.5;
const AIM_Y = 8.5;

export interface FpWeaponFrames {
  idle: Sprite;
  /** Muzzle flash for firearms, a forward thrust for the knife. */
  fire: Sprite;
  /**
   * Aim anchor of a firearm: the top pixel of the front sight in the idle frame. The weapon view puts this column on
   * the screen centre for both frames. The knife has none.
   */
  sight?: { x: number; y: number };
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

  /**
   * Lit bead on top of the front sight at gun-space (r, u, t), over a dark post one pixel tall, so the sight survives
   * the foreshortening. Returns the bead's pixel: the weapon's aim anchor.
   */
  bead(r: number, u: number, t: number): { x: number; y: number } {
    const [px, py] = this.p(r, u, t);
    const x = Math.floor(px);
    const y = Math.floor(py);
    this.cv.set(x, y + 1, C.metalDark);
    this.cv.set(x, y, C.metalLight);
    return { x, y };
  }
}

/** Recoil shift of the whole gun in a fire frame, in sprite pixels. */
type Kick = readonly [number, number];
const NO_KICK: Kick = [0, 0];

/**
 * Rig for a firearm that aims at the crosshair. The rear of a gun `w` wide sits `off` pixels to the right of the
 * vanishing point with its underside on row `oy`; the vanishing point is on the crosshair's row and placed so that the
 * gun's centre line reaches the aim column at depth `ts`, where the front sight stands. The barrel therefore runs
 * from the hand towards the crosshair and ends right under it.
 */
function aimedRig(cv: Canvas, w: number, off: number, oy: number, ts: number, kick: Kick): Rig {
  const vx = AIM_X - (off + w / 2) / (1 + ts);
  return new Rig(cv, vx + off + kick[0], oy + kick[1], vx, AIM_Y);
}

interface Drawn {
  sprite: Sprite;
  sight: { x: number; y: number };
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

function knife(stab: boolean): Sprite {
  const cv = new Canvas(FP_W, FP_H);
  // Guard position, blade direction and blade length.
  const [gx, gy] = stab ? [33, 23] : [38, 30];
  const [tx, ty] = stab ? [26, 8] : [22, 14];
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
  const L = 1.3; // slide length in depth units (1 = the distance from the eye to the rear of the gun)
  const TS = L - 0.1; // depth of the front sight
  const g = aimedRig(cv, W, 17, 28.5, TS, fire ? [1, -1] : NO_KICK); // recoil: the gun kicks back and up
  const back = fire ? -0.12 : 0; // the slide travels back

  // Barrel, exposed in front of the slide while it is back.
  g.box(1.8, 4.2, 3, 6, L / 2, L, C.metalDark, C.metal, C.metalDark);
  // Frame under the slide.
  g.box(0.4, W - 0.4, -2.2, 0, 0, L - 0.08, C.metalDark, C.metalDark, C.metalDark);
  // Slide: lit flat top, mid side, dark rear face.
  g.box(0, W, 0, H, back, L + back, C.metal, C.metalLight, C.metalDark);
  g.line([0, 0, back], [0, 0, L + back], C.outline); // separation line between slide and frame
  for (const t of [0.04, 0.1, 0.16]) g.line([0, 1.2, t + back], [0, H - 1.5, t + back], C.metalDark); // grip serrations
  g.quad([0, 3, 0.5 + back], [0, 5.5, 0.5 + back], [0, 5.5, 0.75 + back], [0, 3, 0.75 + back], C.metalDark); // ejection port
  // Sights: rear notch on the rear face, front blade at the muzzle end.
  const rs = g.p(0, H, back);
  cv.rect(Math.round(rs[0]), Math.round(rs[1]) - 1, 2, 1, C.metalDark);
  cv.rect(Math.round(rs[0]) + W - 2, Math.round(rs[1]) - 1, 2, 1, C.metalDark);
  g.box(W / 2 - 0.8, W / 2 + 0.8, H, H + 2.2, TS - 0.08 + back, TS + 0.06 + back, C.metalDark, C.metalDark, C.metalDark);
  const sight = g.bead(W / 2, H + 2.2, TS + back);
  // Hammer spur on the rear face.
  const hm = g.p(W / 2, H * 0.55, back);
  cv.rect(Math.round(hm[0]) - 1, Math.round(hm[1]), 2, 2, C.metal);

  gripHand(g, -2.2, 0.22);
  cv.outline(C.outline);
  if (fire) {
    const m = g.p(W / 2, H / 2 + 1, L + 0.35);
    flash(cv, m[0], m[1], 5);
  }
  return { sprite: done(cv), sight };
}

/**
 * Left hand and forearm as one piece: a fist seen from behind, closed round a bar or handle that passes through it,
 * then the wrist, the cuff and the sleeve leaving towards the lower left.
 */
const SUPPORT_HAND = [
  '.......lllll....',
  '.....llsssssl...',
  '....lsDsDsDsss..',
  '....ssDsDsDsssd.',
  '....sssssssssdd.',
  '....dssssssssd..',
  '....ddssssssd...',
  '.....ddsssdd....',
  '....ooooooooo...',
  '...cccccccccc...',
  '..ccccccccccc...',
  '..jjjjjjjjjjo...',
  '.jjjJjjjjjjj....',
  'jjjJjjjjjjj.....',
] as const;

/** Supporting left hand with its fist centred on (x, y); the sleeve carries on to the lower left edge. */
function supportHand(cv: Canvas, x: number, y: number): void {
  const ax = x - 9;
  const ay = y - 3;
  for (let i = 0; i < 30; i++) {
    const sx = ax - Math.floor((i + 1) / 2);
    cv.rect(sx, ay + 14 + i, 11, 1, SLEEVE);
    cv.set(sx + 3, ay + 14 + i, SLEEVE_LIGHT);
  }
  cv.map(ax, ay, SUPPORT_HAND, HAND_KEY);
}

// ---------------------------------------------------------------------------------------------
// LMG: box receiver, perforated barrel shroud, side magazine to the left, both hands on the gun.
// ---------------------------------------------------------------------------------------------

function lmg(fire: boolean): Drawn {
  const cv = new Canvas(FP_W, FP_H);
  const W = 6;
  const H = 6.5;
  const TS = 1.23; // depth of the front sight
  const g = aimedRig(cv, W, 21, 29.3, TS, fire ? [1, 1] : NO_KICK);

  // Barrel shroud with cooling holes, muzzle and front sight.
  g.box(2, 4, 2, 4.5, 1.3, 1.42, C.metalDark, C.metal, C.metalDark);
  g.box(1, 5, 1, 5.5, 0.45, 1.3, C.metal, C.metalLight, C.metalDark);
  for (let t = 0.54; t < 1.28; t += 0.105) {
    const h = g.p(1, 3.2, t);
    cv.set(Math.floor(h[0]), Math.floor(h[1]), C.outline);
  }
  g.box(2.5, 3.5, 5.5, 7.5, TS - 0.03, TS + 0.04, C.metalDark, C.metalDark, C.metalDark);
  const sight = g.bead(W / 2, 7.5, TS);

  // Side magazine sticking out to the left, held in the left fist.
  g.box(-21, 0.5, 1.3, 4.3, 0.3, 0.42, C.metalDark, C.metal, C.metalDark);
  g.line([-21, 4.3, 0.3], [0.5, 4.3, 0.3], C.metal);
  const mg = g.p(-11, 2.8, 0.3);
  supportHand(cv, Math.round(mg[0]), Math.round(mg[1]));

  // Receiver: lit top, cocking slot on the side, rear cap and rear sight.
  g.box(0.4, W - 0.4, -2, 0, 0, 0.42, C.metalDark, C.metalDark, C.metalDark);
  g.box(0, W, 0, H, 0, 0.45, C.metal, C.metalLight, C.metalDark);
  g.line([0, 0, 0], [0, 0, 0.45], C.outline);
  g.line([0, 3.4, 0.06], [0, 3.4, 0.3], C.metalDark);
  g.box(W / 2 - 1, W / 2 + 1, H, H + 1.6, 0.04, 0.1, C.metalDark, C.metalDark, C.metalDark);
  const cap = g.p(W / 2, H / 2, 0);
  cv.rect(Math.round(cap[0]) - 1, Math.round(cap[1]) - 1, 2, 2, C.metal);

  gripHand(g, -2, 0.2);
  cv.outline(C.outline);
  if (fire) {
    const m = g.p(3, 4.2, 1.62);
    flash(cv, m[0], m[1], 5);
  }
  return { sprite: done(cv), sight };
}

// ---------------------------------------------------------------------------------------------
// HMG: wide receiver, ribbed cooling jacket, brass ammo belt feeding from the right, both hands on the gun.
// ---------------------------------------------------------------------------------------------

function hmg(fire: boolean): Drawn {
  const cv = new Canvas(FP_W, FP_H);
  const W = 9;
  const H = 9;
  const TS = 1.1; // depth of the front sight
  const g = aimedRig(cv, W, 20, 32.8, TS, fire ? [1, 1] : NO_KICK);

  // Muzzle booster and the ribbed cooling jacket.
  g.box(3, 6, 3, 6, 1.25, 1.42, C.metalDark, C.metal, C.metalDark);
  g.box(1, 8, 1, 8, 0.42, 1.25, C.metal, C.metalLight, C.metalDark);
  for (let t = 0.5; t < 1.24; t += 0.12) {
    g.line([1, 1, t], [1, 8, t], C.metalDark);
    g.line([1, 8, t], [8, 8, t], C.metal);
  }
  g.box(4, 5, 8, 9.8, TS - 0.03, TS + 0.03, C.metalDark, C.metalDark, C.metalDark); // front sight
  const sight = g.bead(W / 2, 9.8, TS);

  // Wooden fore grip under the left edge of the jacket, in the left fist.
  g.box(-1, 2, -6, 1, 0.6, 0.7, C.wood, C.wood, C.woodDark);
  const fg = g.p(0, -3, 0.6);
  supportHand(cv, Math.round(fg[0]), Math.round(fg[1]));

  // Ammo belt fed in from the right, hanging down behind the receiver.
  const feed = g.p(W, 5.5, 0.22);
  for (let i = 0; i < 5; i++) {
    // One round per link, a gap between them so the outline separates the cartridges.
    const x = Math.round(feed[0]) - 2 + i * 3;
    const y = Math.round(feed[1]) - 1 + Math.round((i * i) / 2);
    cv.rect(x, y, 2, 5, C.buckle);
    cv.rect(x, y + 4, 2, 1, C.belt);
  }

  // Receiver box with a lit top cover and a feed slot.
  g.box(0.5, W - 0.5, -2, 0, 0, 0.4, C.metalDark, C.metalDark, C.metalDark);
  g.box(0, W, 0, H, 0, 0.42, C.metal, C.metalLight, C.metalDark);
  g.line([0, 0, 0], [0, 0, 0.42], C.outline);
  g.line([0, H, 0.2], [W, H, 0.2], C.metal); // top cover hinge
  g.quad([0, 4, 0.12], [0, 7, 0.12], [0, 7, 0.32], [0, 4, 0.32], C.outline); // feed slot
  g.box(W / 2 - 1.5, W / 2 + 1.5, H, H + 2, 0.03, 0.09, C.metalDark, C.metalDark, C.metalDark); // rear sight
  // Rear face: buffer cap.
  const cap = g.p(W / 2, H / 2, 0);
  cv.rect(Math.round(cap[0]) - 2, Math.round(cap[1]) - 1, 4, 3, C.metal);
  cv.rect(Math.round(cap[0]) - 1, Math.round(cap[1]), 2, 1, C.metalDark);

  gripHand(g, -2, 0.2, 3);
  cv.outline(C.outline);
  if (fire) {
    const m = g.p(4.5, 5.5, 1.65);
    flash(cv, m[0], m[1], 6);
  }
  return { sprite: done(cv), sight };
}

function firearm(draw: (fire: boolean) => Drawn): FpWeaponFrames {
  const idle = draw(false);
  return { idle: idle.sprite, fire: draw(true).sprite, sight: idle.sight };
}

export function buildFpWeapons(): FpWeaponArt {
  return {
    knife: { idle: knife(false), fire: knife(true) },
    pistol: firearm(pistol),
    lmg: firearm(lmg),
    hmg: firearm(hmg),
  };
}
