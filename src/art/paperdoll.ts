import { C } from './palette';

/** Palette-indexed image; index 0 is transparent. */
export interface Sprite {
  w: number;
  h: number;
  px: Uint8Array;
}

export interface SpriteSet {
  /** Walk frames per view; [0] is the standing frame. */
  views: Record<'front' | 'side' | 'back', Sprite[]>;
  /** [aim, fire]; the fire frame carries a muzzle flash drawn in the FLASH_INDICES colours. */
  shoot: Sprite[];
  pain: Sprite;
  /** Stagger, kneel, fall, lying on the floor (last). */
  death: Sprite[];
}

export type ColorKey = 'skin' | 'uniform' | 'uniformDark' | 'helmet' | 'boots' | 'metal' | 'accent';
export type ExtraColorKey =
  | 'outline'
  | 'uniformLight'
  | 'helmetDark'
  | 'helmetLight'
  | 'skinLight'
  | 'skinShadow'
  | 'belt'
  | 'bootsLight'
  | 'metalDark'
  | 'metalLight'
  | 'wood'
  | 'woodDark'
  | 'eye'
  | 'mouth'
  | 'blood'
  | 'flashCore'
  | 'flashMid'
  | 'flashEdge';

export interface DollSpec {
  w: number;
  h: number;
  /** Palette indices. The seven main tones are required; the extras default to the shared palette ramps. */
  colors: Record<ColorKey, number> & Partial<Record<ExtraColorKey, number>>;
}

export interface Pose {
  /** -1..1: which leg is forward (side view) or lifted (front/back view); 0 = standing. */
  legPhase: number;
  arms: 'down' | 'aim' | 'fire' | 'pain';
  /** 0 = stagger, 1 = kneel, 2 = falling, 3 = lying on the floor. When set, `arms` is ignored. */
  deathStage?: 0 | 1 | 2 | 3;
}

export type DollView = 'front' | 'side' | 'back';

/** Resolved tones used by the drawing code. */
interface Tones {
  outline: number;
  u: number;
  uL: number;
  uD: number;
  h: number;
  hD: number;
  hL: number;
  s: number;
  sL: number;
  sD: number;
  belt: number;
  buckle: number;
  boots: number;
  bootsL: number;
  m: number;
  mD: number;
  mL: number;
  wood: number;
  woodD: number;
  eye: number;
  mouth: number;
  blood: number;
  f1: number;
  f2: number;
  f3: number;
}

function tones(spec: DollSpec): Tones {
  const c = spec.colors;
  return {
    outline: c.outline ?? C.outline,
    u: c.uniform,
    uL: c.uniformLight ?? C.uniformLight,
    uD: c.uniformDark,
    h: c.helmet,
    hD: c.helmetDark ?? C.helmetDark,
    hL: c.helmetLight ?? C.helmetLight,
    s: c.skin,
    sL: c.skinLight ?? C.skinLight,
    sD: c.skinShadow ?? C.skinShadow,
    belt: c.belt ?? C.belt,
    buckle: c.accent,
    boots: c.boots,
    bootsL: c.bootsLight ?? C.bootsLight,
    m: c.metal,
    mD: c.metalDark ?? C.metalDark,
    mL: c.metalLight ?? C.metalLight,
    wood: c.wood ?? C.wood,
    woodD: c.woodDark ?? C.woodDark,
    eye: c.eye ?? C.eye,
    mouth: c.mouth ?? C.mouth,
    blood: c.blood ?? C.blood,
    f1: c.flashCore ?? C.flashCore,
    f2: c.flashMid ?? C.flashMid,
    f3: c.flashEdge ?? C.flashEdge,
  };
}

/** Small pixel canvas with the drawing primitives the paper doll needs. */
class Canvas {
  readonly px: Uint8Array;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.px = new Uint8Array(w * h);
  }

  set(x: number, y: number, c: number): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.px[y * this.w + x] = c;
  }

  get(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.px[y * this.w + x]!;
  }

  rect(x: number, y: number, w: number, h: number, c: number): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }

  /** Filled ellipse; (cx, cy) in pixel-edge coordinates, so cx = 16 is the boundary between columns 15 and 16. */
  ellipse(cx: number, cy: number, rx: number, ry: number, c: number): void {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.set(x, y, c);
      }
    }
  }

  /** 1 px line (Bresenham). */
  line(x0: number, y0: number, x1: number, y1: number, c: number): void {
    let x = x0;
    let y = y0;
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.set(x, y, c);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y += sy;
      }
    }
  }

  /** Limb: a t x t square stamped along a line (t = thickness in pixels). */
  limb(x0: number, y0: number, x1: number, y1: number, t: number, c: number): void {
    const o = Math.floor(t / 2);
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= n; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / n);
      const y = Math.round(y0 + ((y1 - y0) * i) / n);
      this.rect(x - o, y - o, t, t, c);
    }
  }

  /** Copies the non-transparent pixels of `src`, shifting each row by dx(y) and everything by dy. */
  blit(src: Canvas, dxOfRow: (y: number) => number, dy = 0): void {
    for (let y = 0; y < src.h; y++) {
      const ox = dxOfRow(y);
      for (let x = 0; x < src.w; x++) {
        const c = src.px[y * src.w + x]!;
        if (c !== 0) this.set(x + ox, y + dy, c);
      }
    }
  }

  /** Paints `c` on every transparent pixel that touches an opaque one (4-neighbourhood). */
  outline(c: number): void {
    const add: number[] = [];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.px[y * this.w + x] !== 0) continue;
        if (this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1)) add.push(y * this.w + x);
      }
    }
    for (const i of add) this.px[i] = c;
  }
}

const GROUND = 46;

// ---------------------------------------------------------------------------------------------
// Head
// ---------------------------------------------------------------------------------------------

/**
 * Plain M35-style steel helmet on a stern face. Front/back are centred on column boundary 16 + dx, the side view
 * (facing screen-right) on 15 + dx. Dome ~1 px wider than the head, sitting low over the brow with a short visor,
 * and a flared skirt that comes down over the ears and nape. `pain` opens the mouth and squeezes the eyes.
 */
function head(u: Canvas, t: Tones, view: DollView, pain: boolean, dx = 0): void {
  if (view === 'side') {
    const cx = 15 + dx;
    u.rect(cx - 3, 16, 4, 3, t.sD); // neck
    // face profile, rows 10..17
    u.rect(cx + 1, 10, 5, 2, t.sL);
    u.rect(cx + 1, 12, 6, 1, t.sL);
    u.rect(cx + 1, 13, 7, 1, t.sL); // nose tip at cx + 7
    u.rect(cx + 1, 14, 6, 2, t.sL);
    u.rect(cx + 1, 16, 5, 1, t.sL);
    u.rect(cx + 2, 17, 4, 1, t.s); // chin
    u.rect(cx + 2, 18, 4, 1, t.sD); // shadow under the chin
    u.rect(cx + 1, 11, 6, 1, t.sD); // shadow under the visor
    u.rect(cx + 1, 14, 1, 3, t.s); // cheek away from the light
    u.set(cx + 6, 14, t.sD); // nostril shadow
    u.set(cx + 5, 12, t.eye); // eye, set back from the nose tip
    u.set(cx + 4, 11, t.eye); // brow furrow
    if (pain) {
      u.rect(cx + 4, 15, 2, 2, t.mouth);
      u.set(cx + 4, 12, t.eye);
    } else {
      u.rect(cx + 4, 16, 3, 1, t.sD); // flat mouth
    }
    u.set(cx - 1, 13, t.s); // ear
    u.set(cx - 1, 14, t.s);
    // helmet: dome, short visor and a skirt whose lower edge slopes down and back over the neck
    for (let y = 2; y <= 16; y++) {
      for (let x = cx - 8; x <= cx + 7; x++) {
        const rim = 9 + Math.round(((cx + 7 - x) * 6) / 15);
        const dx2 = (x + 0.5 - (cx - 0.5)) / 6.5;
        const dy2 = (y + 0.5 - 8.7) / 4.7;
        const inDome = dx2 * dx2 + dy2 * dy2 <= 1;
        const inSkirt = y >= 9 && x >= cx - 8 && x <= cx + 5;
        const visor = x >= cx + 6 && y >= 8 && y <= 9;
        if (y > rim || !(inDome || inSkirt || visor)) continue;
        u.set(x, y, y >= rim - (x >= cx + 6 ? 1 : 0) ? t.hD : x <= cx - 5 && y >= 4 ? t.hD : t.h);
      }
    }
    u.line(cx, 13, cx + 3, 17, t.hD); // chin strap
    u.set(cx + 1, 5, t.hL); // dull highlight on the upper front of the dome
    u.set(cx + 2, 6, t.hL);
    return;
  }
  const cx = 16 + dx;
  u.rect(cx - 2, 18, 4, 2, t.sD); // neck
  // Bell-shaped dome (rows 4..9), narrowest at the top and widening towards the brow.
  const widths: readonly (readonly [number, number])[] = [
    [4, 6],
    [5, 8],
    [6, 10],
    [7, 10],
    [8, 12],
    [9, 12],
  ];
  for (const [y, w] of widths) u.rect(cx - w / 2, y, w, 1, t.h);
  if (view === 'front') {
    u.rect(cx - 4, 10, 8, 7, t.sL); // face
    u.rect(cx - 3, 17, 6, 1, t.sL); // angular jaw, narrowing to the chin
    u.rect(cx - 2, 18, 4, 1, t.s);
    u.rect(cx - 2, 19, 4, 1, t.sD); // shadow under the chin
    u.rect(cx + 2, 12, 2, 5, t.s); // cheek away from the light
    u.rect(cx + 3, 15, 1, 2, t.sD); // darker jaw edge
    u.rect(cx - 4, 11, 8, 1, t.sD); // shadow band under the rim
    u.set(cx - 2, 11, t.eye); // furrow at the inner brow corners
    u.set(cx + 1, 11, t.eye);
    u.rect(cx - 3, 12, 2, 1, t.eye); // eyes: 1 px of temple skin beside each, 2 px of nose bridge between
    u.rect(cx + 1, 12, 2, 1, t.eye);
    if (pain) {
      u.set(cx - 4, 11, t.eye);
      u.set(cx + 3, 11, t.eye);
    }
    u.set(cx - 1, 13, t.sL); // nose bridge
    u.set(cx - 1, 14, t.sL);
    u.set(cx, 13, t.s); // shadow side of the nose
    u.set(cx, 14, t.s);
    u.set(cx, 15, t.sD); // nostril shadow
    if (pain) {
      u.rect(cx - 1, 16, 2, 2, t.mouth);
    } else {
      u.rect(cx - 1, 17, 3, 1, t.sD); // flat mouth, a long philtrum above it
      u.set(cx - 1, 17, t.eye);
      u.set(cx + 1, 17, t.eye);
    }
    // skirt: down along the temples to mouth level with a slight outward kick
    u.rect(cx - 6, 10, 2, 6, t.h);
    u.rect(cx + 4, 10, 2, 6, t.hD);
    u.set(cx - 7, 15, t.hD);
    u.set(cx + 6, 15, t.hD);
    u.rect(cx - 6, 15, 2, 1, t.hD);
    u.rect(cx + 4, 15, 2, 1, t.hD);
    u.rect(cx - 6, 10, 12, 1, t.hD); // dark underside of the visor
    u.set(cx - 4, 16, t.hD); // chin strap along the jaw
    u.set(cx - 3, 17, t.hD);
    u.set(cx - 3, 18, t.hD);
    u.set(cx + 3, 16, t.hD);
    u.set(cx + 2, 17, t.hD);
    u.set(cx + 2, 18, t.hD);
  } else {
    u.rect(cx - 6, 10, 12, 6, t.h); // skirt over the back of the head
    u.rect(cx + 4, 10, 2, 6, t.hD);
    u.rect(cx - 6, 14, 12, 2, t.hD);
    u.rect(cx - 7, 15, 14, 1, t.hD); // flared lower edge
    u.rect(cx - 6, 10, 12, 1, t.hD);
    u.rect(cx - 4, 16, 8, 1, t.hD); // skirt continues lower at the nape, tapering
    u.rect(cx - 3, 17, 6, 1, t.sD);
  }
  u.set(cx - 2, 5, t.hL); // dull highlight, upper left of the dome
  u.set(cx - 1, 5, t.hL);
  u.set(cx - 3, 6, t.hL);
  u.rect(cx + 3, 6, 2, 3, t.hD); // darker right side
  u.set(cx + 2, 5, t.hD);
  u.set(cx + 3, 8, t.hD);
  u.set(cx + 2, 4, t.hD);
}

// ---------------------------------------------------------------------------------------------
// Legs
// ---------------------------------------------------------------------------------------------

/** Front/back legs: legPhase lifts one foot a little. */
function legsFrontBack(cv: Canvas, t: Tones, p: number): void {
  const liftL = Math.round(3 * Math.max(0, p));
  const liftR = Math.round(3 * Math.max(0, -p));
  cv.rect(11, 33, 10, 5, t.u); // hips
  cv.rect(11, 37, 10, 1, t.uD);
  const leg = (x: number, lift: number, inner: number): void => {
    const bottom = GROUND - lift;
    cv.rect(x, 38, 4, bottom - 3 - 38, t.u);
    cv.rect(inner, 38, 1, bottom - 3 - 38, t.uD);
    cv.rect(x - 1, bottom - 3, 5, 4, t.boots);
    cv.rect(x - 1, bottom - 3, 5, 1, t.bootsL);
    cv.rect(x - 1, bottom - 2, 2, 1, t.bootsL);
  };
  leg(11, liftL, 14);
  leg(17, liftR, 17);
}

/** Side legs: one leg forward, one back (far leg darker). */
function legsSide(cv: Canvas, t: Tones, p: number): void {
  const dx = Math.round(4 * p);
  cv.rect(11, 33, 9, 4, t.u);
  const leg = (swing: number, near: boolean): void => {
    const lift = swing < 0 ? 1 : 0;
    const bottom = GROUND - lift;
    const fx = 15 + swing;
    cv.limb(15, 36, fx, bottom - 4, 4, near ? t.u : t.uD);
    cv.rect(fx - 2, bottom - 3, 7, 4, near ? t.boots : t.outline);
    cv.rect(fx - 2, bottom - 3, 7, 1, t.bootsL);
    cv.rect(fx + 4, bottom - 2, 1, 2, near ? t.bootsL : t.boots);
  };
  leg(-dx, false);
  leg(dx, true);
}

// ---------------------------------------------------------------------------------------------
// Upper bodies: standing
// ---------------------------------------------------------------------------------------------

function rifleSide(u: Canvas, t: Tones): void {
  u.rect(11, 22, 5, 4, t.woodD); // stock against the shoulder
  u.rect(12, 22, 4, 1, t.wood);
  u.rect(16, 23, 8, 3, t.m); // receiver
  u.rect(16, 23, 8, 1, t.mL);
  u.rect(16, 25, 8, 1, t.mD);
  u.rect(24, 23, 5, 2, t.m); // barrel
  u.rect(24, 23, 5, 1, t.mL);
  u.rect(21, 26, 2, 4, t.mD); // magazine
  u.rect(24, 25, 4, 1, t.woodD); // handguard underside
  u.set(28, 22, t.mD); // front sight
}

function sideUpper(u: Canvas, t: Tones, arms: Pose['arms']): void {
  // far arm (behind the torso)
  const aiming = arms === 'aim' || arms === 'fire';
  if (arms === 'down') u.limb(13, 21, 13, 32, 3, t.uD);
  else if (aiming) u.limb(15, 22, 21, 26, 3, t.uD);
  else u.limb(13, 21, 9, 15, 3, t.uD);
  // torso
  u.rect(11, 19, 9, 15, t.u);
  u.rect(11, 20, 2, 12, t.uD);
  u.rect(18, 20, 2, 12, t.uL);
  u.rect(11, 32, 9, 2, t.belt);
  u.rect(18, 32, 2, 2, t.buckle);
  u.rect(15, 29, 3, 3, t.belt); // ammo pouch
  u.rect(15, 29, 3, 1, t.uD);
  u.rect(13, 18, 6, 2, t.uD); // collar
  head(u, t, 'side', arms === 'pain');
  if (aiming) {
    rifleSide(u, t);
    // near arm: elbow down, forearm up to the grip
    u.limb(15, 22, 17, 29, 4, t.uL);
    u.limb(17, 29, 20, 26, 3, t.uL);
    u.rect(14, 22, 1, 6, t.uD); // shading behind the arm
    u.rect(19, 25, 3, 3, t.sL); // trigger hand
    u.rect(24, 24, 3, 3, t.sL); // support hand on the handguard
    u.rect(24, 26, 3, 1, t.sD);
  } else if (arms === 'down') {
    u.limb(15, 21, 14, 31, 4, t.uL);
    u.rect(12, 21, 1, 11, t.uD);
    u.rect(12, 32, 4, 1, t.uD); // cuff
    u.rect(12, 33, 4, 3, t.sL);
    u.rect(12, 35, 4, 1, t.sD);
    // rifle slung low, muzzle up behind the shoulder
    u.line(10, 36, 10, 21, t.mD);
    u.line(9, 36, 9, 22, t.woodD);
  } else {
    // pain: near arm thrown back, hand open
    u.limb(15, 21, 10, 16, 4, t.uL);
    u.rect(7, 12, 4, 4, t.sL);
    u.rect(7, 15, 4, 1, t.sD);
  }
}

function frontUpper(u: Canvas, t: Tones, arms: Pose['arms']): void {
  const aiming = arms === 'aim' || arms === 'fire';
  // torso and shoulders
  u.rect(10, 19, 12, 15, t.u);
  u.rect(8, 19, 16, 3, t.u);
  u.set(8, 19, 0);
  u.set(23, 19, 0);
  u.rect(11, 22, 1, 10, t.uL); // left light edge
  u.rect(20, 22, 2, 11, t.uD); // right shade
  u.rect(13, 18, 6, 2, t.uD); // collar
  u.set(15, 19, t.sD);
  u.set(16, 19, t.sD);
  u.rect(15, 20, 1, 12, t.uD); // button placket
  u.rect(12, 24, 3, 3, t.uL); // chest pockets
  u.rect(12, 24, 3, 1, t.uD);
  u.rect(17, 24, 3, 3, t.u);
  u.rect(17, 24, 3, 1, t.uD);
  u.rect(10, 32, 12, 2, t.belt);
  u.rect(15, 32, 2, 2, t.buckle);
  u.set(15, 32, t.mL);

  if (!aiming && arms !== 'pain') {
    // arms down, separated from the torso by a dark inner edge
    u.rect(6, 20, 4, 14, t.u);
    u.rect(22, 20, 4, 14, t.u);
    u.set(6, 20, 0);
    u.set(25, 20, 0);
    u.rect(9, 22, 1, 12, t.uD);
    u.rect(22, 22, 1, 12, t.uD);
    u.rect(7, 22, 1, 9, t.uL);
    u.rect(25, 22, 1, 9, t.uD);
    u.rect(6, 32, 4, 2, t.uD); // cuffs
    u.rect(22, 32, 4, 2, t.uD);
    u.rect(6, 34, 3, 3, t.sL); // hands
    u.rect(23, 34, 3, 3, t.sL);
    u.rect(6, 36, 3, 1, t.sD);
    u.rect(23, 36, 3, 1, t.sD);
    // rifle slung on the right shoulder, muzzle above it
    u.line(25, 30, 25, 18, t.mD);
    u.rect(24, 30, 2, 7, t.woodD);
    u.set(24, 30, t.wood);
  } else if (aiming) {
    // gun across the body from lower right (stock) to upper left (muzzle)
    u.limb(8, 28, 12, 25, 3, t.uD); // left forearm behind the gun
    u.limb(23, 22, 24, 28, 4, t.u); // right upper arm
    u.rect(24, 22, 1, 7, t.uD);
    u.limb(24, 31, 18, 27, 4, t.woodD); // stock
    u.line(23, 29, 19, 26, t.wood);
    u.limb(20, 27, 9, 21, 3, t.m); // receiver and barrel
    u.line(20, 26, 9, 20, t.mL);
    u.line(20, 28, 10, 23, t.mD);
    u.rect(6, 19, 3, 3, t.mD); // muzzle
    u.rect(15, 28, 2, 3, t.mD); // magazine
    u.limb(8, 22, 8, 28, 4, t.u); // left upper arm
    u.rect(6, 22, 1, 7, t.uD);
    u.limb(8, 29, 12, 24, 3, t.uL); // left forearm
    u.rect(11, 22, 3, 3, t.sL); // support hand
    u.rect(11, 24, 3, 1, t.sD);
    u.limb(24, 29, 20, 27, 3, t.u); // right forearm
    u.rect(18, 26, 3, 3, t.sL); // trigger hand
    u.rect(18, 28, 3, 1, t.sD);
  } else {
    // pain: one arm clutches the ribs, the other flung out
    u.limb(8, 22, 7, 28, 4, t.u);
    u.limb(8, 28, 13, 27, 3, t.uL);
    u.rect(12, 26, 3, 3, t.sL);
    u.rect(12, 28, 3, 1, t.sD);
    u.rect(6, 22, 1, 7, t.uD);
    u.limb(23, 22, 27, 25, 4, t.u);
    u.rect(24, 21, 4, 1, t.uD);
    u.rect(27, 22, 4, 4, t.sL);
    u.rect(27, 25, 4, 1, t.sD);
    // dropped rifle in the flung hand, barrel down
    u.line(30, 26, 30, 36, t.mD);
    u.line(31, 26, 31, 34, t.woodD);
  }
  head(u, t, 'front', arms === 'pain');
}

function backUpper(u: Canvas, t: Tones, arms: Pose['arms']): void {
  const aiming = arms === 'aim' || arms === 'fire';
  u.rect(10, 19, 12, 15, t.u);
  u.rect(8, 19, 16, 3, t.u);
  u.set(8, 19, 0);
  u.set(23, 19, 0);
  u.rect(11, 22, 1, 10, t.uL);
  u.rect(20, 22, 2, 11, t.uD);
  u.rect(13, 18, 6, 2, t.uD);
  u.rect(15, 20, 1, 12, t.uD); // back seam
  u.line(11, 21, 15, 29, t.belt); // Y-straps
  u.line(20, 21, 16, 29, t.belt);
  u.rect(18, 28, 4, 4, t.uD); // bread bag
  u.rect(18, 28, 4, 1, t.belt);
  u.rect(10, 32, 12, 2, t.belt);
  u.rect(11, 32, 3, 2, t.uD); // pouches
  u.rect(18, 32, 3, 2, t.uD);

  if (aiming) {
    // arms forward and hidden by the torso; elbows and the stock show at the sides
    u.limb(7, 22, 7, 27, 4, t.u);
    u.rect(5, 22, 1, 6, t.uD);
    u.limb(24, 22, 24, 27, 4, t.u);
    u.rect(26, 22, 1, 6, t.uD);
    u.rect(21, 22, 4, 3, t.woodD); // stock behind the shoulder
    u.rect(21, 22, 4, 1, t.wood);
  } else if (arms === 'pain') {
    u.limb(8, 22, 4, 17, 4, t.u);
    u.rect(2, 13, 4, 4, t.sL);
    u.limb(23, 22, 27, 26, 4, t.u);
    u.rect(26, 26, 4, 4, t.sL);
  } else {
    u.rect(6, 20, 4, 14, t.u);
    u.rect(22, 20, 4, 14, t.u);
    u.set(6, 20, 0);
    u.set(25, 20, 0);
    u.rect(9, 22, 1, 12, t.uD);
    u.rect(22, 22, 1, 12, t.uD);
    u.rect(7, 22, 1, 9, t.uL);
    u.rect(25, 22, 1, 9, t.uD);
    u.rect(6, 32, 4, 2, t.uD);
    u.rect(22, 32, 4, 2, t.uD);
    u.rect(6, 34, 3, 3, t.sL);
    u.rect(23, 34, 3, 3, t.sL);
    u.rect(6, 36, 3, 1, t.sD);
    u.rect(23, 36, 3, 1, t.sD);
    u.line(25, 30, 25, 18, t.mD);
    u.rect(24, 30, 2, 7, t.woodD);
  }
  head(u, t, 'back', arms === 'pain');
}

/** Muzzle flash, painted after the outline so it keeps its own colours. */
function muzzleFlash(cv: Canvas, t: Tones, cx: number, cy: number, big = 1): void {
  cv.ellipse(cx, cy, 3 * big, 3 * big, t.f3);
  cv.line(cx - 4 * big, cy, cx + 4 * big, cy, t.f3);
  cv.line(cx, cy - 4 * big, cx, cy + 4 * big, t.f3);
  cv.ellipse(cx, cy, 2 * big, 2 * big, t.f2);
  cv.ellipse(cx, cy, 1, 1, t.f1);
}

// ---------------------------------------------------------------------------------------------
// Death
// ---------------------------------------------------------------------------------------------

function deathFrame(cv: Canvas, t: Tones, stage: 0 | 1 | 2 | 3, view: DollView): void {
  const u = new Canvas(cv.w, cv.h);
  if (stage === 0) {
    // stagger: leaning back, arms thrown wide, rifle falling away
    legsFrontBack(cv, t, 1);
    frontUpper(u, t, 'pain');
    const body = new Canvas(cv.w, cv.h);
    body.blit(u, (y) => -Math.round((3 * Math.max(0, 34 - y)) / 15));
    cv.blit(body, () => 0, 1);
    cv.set(0, 0, 0);
    return;
  }
  if (stage === 1) {
    // kneel: thighs and knees on the floor, torso sagging forward, head down
    cv.rect(9, 40, 6, 6, t.u);
    cv.rect(17, 40, 6, 6, t.u);
    cv.rect(14, 40, 1, 6, t.uD);
    cv.rect(17, 40, 1, 6, t.uD);
    cv.rect(9, 44, 6, 3, t.uD);
    cv.rect(17, 44, 6, 3, t.uD);
    cv.rect(6, 44, 4, 3, t.boots); // boots splayed out behind the knees
    cv.rect(22, 44, 4, 3, t.boots);
    cv.rect(6, 44, 4, 1, t.bootsL);
    cv.rect(22, 44, 4, 1, t.bootsL);
    u.rect(10, 28, 12, 14, t.u);
    u.rect(8, 28, 16, 3, t.u);
    u.rect(11, 30, 1, 8, t.uL);
    u.rect(19, 30, 3, 10, t.uD);
    u.rect(10, 40, 12, 2, t.belt);
    u.rect(15, 40, 2, 2, t.buckle);
    u.rect(13, 27, 6, 2, t.uD);
    // arms hanging, hands on the thighs
    u.rect(6, 29, 4, 11, t.u);
    u.rect(22, 29, 4, 11, t.u);
    u.rect(9, 31, 1, 9, t.uD);
    u.rect(22, 31, 1, 9, t.uD);
    u.rect(6, 40, 4, 3, t.sL);
    u.rect(22, 40, 4, 3, t.sL);
    const h = new Canvas(cv.w, cv.h);
    head(h, t, view === 'back' ? 'back' : 'front', true);
    // drop the head onto the shoulders (rows 18.. -> 27..) and tilt it forward
    u.blit(h, () => 1, 9);
    cv.blit(u, () => 0);
    return;
  }
  if (stage === 2) {
    // falling backwards: body slanted across the frame
    const g = u;
    g.limb(23, 41, 29, 44, 4, t.u); // far leg
    g.rect(28, 42, 4, 4, t.boots);
    g.limb(21, 40, 28, 46, 5, t.u); // near leg
    g.rect(27, 43, 5, 4, t.boots);
    g.limb(11, 33, 20, 40, 8, t.u); // torso
    g.limb(11, 31, 18, 37, 2, t.uL);
    g.limb(14, 42, 20, 35, 2, t.belt);
    g.limb(10, 38, 4, 43, 3, t.u); // arms thrown up and back
    g.rect(2, 41, 3, 3, t.sL);
    g.limb(13, 29, 7, 24, 3, t.u);
    g.rect(4, 21, 3, 3, t.sL);
    g.ellipse(8, 31, 5.5, 5.5, t.h); // helmet, tilted back
    g.ellipse(11, 35, 3, 3, t.sL);
    g.rect(10, 35, 3, 1, t.eye); // eye slit
    g.rect(10, 38, 3, 1, t.sD); // flat mouth
    g.limb(6, 33, 12, 33, 2, t.hD); // visor edge
    g.limb(4, 34, 5, 38, 2, t.hD); // skirt flaring behind the head
    g.line(4, 28, 7, 26, t.hL);
    // rifle flying out of the hands
    g.limb(3, 17, 9, 14, 2, t.m);
    g.limb(9, 14, 11, 13, 2, t.woodD);
    cv.blit(g, () => 0);
    return;
  }
  // stage 3: lying on the back, head left, boots right
  cv.ellipse(15, 46.5, 14, 1.8, t.blood); // blood pool
  cv.rect(15, 40, 9, 7, t.u); // chest
  cv.rect(15, 40, 9, 1, t.uL);
  cv.rect(15, 45, 9, 2, t.uD);
  cv.rect(23, 40, 2, 7, t.belt); // belt
  cv.rect(24, 42, 1, 2, t.buckle);
  cv.rect(25, 42, 4, 5, t.u); // thighs
  cv.rect(25, 42, 4, 1, t.uL);
  cv.rect(25, 46, 4, 1, t.uD);
  cv.rect(28, 41, 4, 4, t.boots); // boots (near foot up)
  cv.rect(28, 41, 4, 1, t.bootsL);
  cv.rect(29, 45, 3, 2, t.boots);
  cv.rect(12, 43, 3, 3, t.sD); // neck
  cv.ellipse(7, 43, 5.5, 4.5, t.h); // helmet, top-down
  cv.rect(2, 40, 2, 7, t.hD); // flared skirt at the back
  cv.rect(4, 39, 4, 1, t.hL);
  cv.rect(11, 40, 2, 7, t.hD); // visor edge
  cv.rect(13, 41, 2, 5, t.sL); // face turned up
  cv.set(13, 42, t.eye);
  cv.set(13, 44, t.eye);
  cv.set(14, 45, t.sD);
  cv.limb(17, 44, 21, 46, 3, t.uL); // arm along the body
  cv.rect(21, 45, 3, 2, t.sL);
  // rifle lying on the floor in front of the body
  cv.rect(14, 46, 10, 1, t.mD);
  cv.rect(13, 46, 3, 1, t.woodD);
}

// ---------------------------------------------------------------------------------------------
// drawDoll
// ---------------------------------------------------------------------------------------------

/**
 * Draws a humanoid from primitives (rects, ellipses, lines, pixel overrides) into a `spec.w` x `spec.h` sprite.
 * The figure stands on the bottom row; a 1 px outline in the `outline` tone is added around the silhouette.
 * Designed for 32x48; the death stages ignore `arms` and `legPhase`.
 */
export function drawDoll(spec: DollSpec, pose: Pose, view: DollView): Sprite {
  const t = tones(spec);
  const cv = new Canvas(spec.w, spec.h);

  if (pose.deathStage !== undefined) {
    deathFrame(cv, t, pose.deathStage, view);
    cv.outline(t.outline);
    return { w: cv.w, h: cv.h, px: cv.px };
  }

  const u = new Canvas(spec.w, spec.h);
  if (view === 'front') {
    legsFrontBack(cv, t, pose.legPhase);
    frontUpper(u, t, pose.arms);
  } else if (view === 'back') {
    legsFrontBack(cv, t, pose.legPhase);
    backUpper(u, t, pose.arms);
  } else {
    legsSide(cv, t, pose.legPhase);
    sideUpper(u, t, pose.arms);
  }
  // Pain recoil: shear the upper body back, more the higher the row.
  const lean = pose.arms === 'pain' ? (view === 'side' ? -3 : -2) : 0;
  cv.blit(u, (y) => Math.round((lean * Math.max(0, 34 - y)) / 31));

  cv.outline(t.outline);
  if (pose.arms === 'fire') {
    if (view === 'front') muzzleFlash(cv, t, 5, 19);
    else if (view === 'side') muzzleFlash(cv, t, 29, 23.5, 0.7);
  }
  return { w: cv.w, h: cv.h, px: cv.px };
}
