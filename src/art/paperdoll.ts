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
  | 'uniformDeep'
  | 'helmetDark'
  | 'helmetLight'
  | 'skinLight'
  | 'skinShadow'
  | 'skinDeep'
  | 'eyeWhite'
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
  /** 'ready' = weapon held across the body in both hands (standing and walking). */
  arms: 'ready' | 'aim' | 'fire' | 'pain';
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
  /** Separation line between overlapping body parts (darkest uniform tone). */
  edge: number;
  h: number;
  hD: number;
  hL: number;
  s: number;
  sL: number;
  sD: number;
  /** Skin in the helmet's shadow. */
  sK: number;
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
  eyeW: number;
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
    edge: c.uniformDeep ?? C.uniformDeep,
    h: c.helmet,
    hD: c.helmetDark ?? C.helmetDark,
    hL: c.helmetLight ?? C.helmetLight,
    s: c.skin,
    sL: c.skinLight ?? C.skinLight,
    sD: c.skinShadow ?? C.skinShadow,
    sK: c.skinDeep ?? C.skinDeep,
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
    eyeW: c.eyeWhite ?? C.eyeWhite,
    mouth: c.mouth ?? C.mouth,
    blood: c.blood ?? C.blood,
    f1: c.flashCore ?? C.flashCore,
    f2: c.flashMid ?? C.flashMid,
    f3: c.flashEdge ?? C.flashEdge,
  };
}

/** Small pixel canvas with the drawing primitives the paper doll needs. */
export class Canvas {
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

  /**
   * Composites `src` over this canvas, shifted by (dx, dy). Where the edge of `src` lies over pixels that are already
   * painted, a 1 px line in `edge` is drawn first, so overlapping parts (arm over torso, gun over chest) stay apart.
   */
  stamp(src: Canvas, edge: number, dx = 0, dy = 0): void {
    for (let y = 0; y < src.h; y++) {
      for (let x = 0; x < src.w; x++) {
        if (src.px[y * src.w + x] !== 0) continue;
        if (!(src.get(x - 1, y) || src.get(x + 1, y) || src.get(x, y - 1) || src.get(x, y + 1))) continue;
        if (this.get(x + dx, y + dy) !== 0) this.set(x + dx, y + dy, edge);
      }
    }
    this.blit(src, () => dx, dy);
  }

  /** Paints the rows of `rows` (one character per pixel, looked up in `key`; unknown characters are skipped). */
  map(x: number, y: number, rows: readonly string[], key: Readonly<Record<string, number>>): void {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const c = key[row[i]!];
        if (c !== undefined) this.set(x + i, y + j, c);
      }
    });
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

/** Characters of the face maps below. */
function faceKey(t: Tones): Record<string, number> {
  return { B: t.eye, W: t.eyeW, d: t.sK, s: t.sD, S: t.s, L: t.sL, R: t.mouth };
}

/**
 * Front face, rows 11..19, 8 px wide. The brow band lies in the helmet's shadow; the brows slope down to the nose
 * (a scowl) with a 1 px glint under each, the mouth is a hard line with the corners pulled down.
 */
const FACE_FRONT: readonly string[] = [
  'BBddddBB',
  'dWBddBWd',
  'SLLLSLLs',
  'LLLLsLSs',
  'sSLLLLSs',
  'sLddddSd',
  '  SLLS  ',
  '  SSSs  ',
  '  dddd  ',
];

/** Pain: inner brow ends pulled up, eyes squeezed shut, mouth open. */
const FACE_FRONT_PAIN: readonly string[] = [
  'ddBddBdd',
  'BBddddBB',
  'SLLLSLLs',
  'LLLLsLSs',
  'sSLBBLSs',
  'sLLRRSSd',
  '  sRRs  ',
  '  SSSs  ',
  '  dddd  ',
];

/**
 * Plain M35-style steel helmet on a scowling face, drawn at its home position: front/back centred on column
 * boundary 16, the side view (facing screen-right) on 15. Dome ~1 px wider than the head, sitting low over the brow
 * with a short visor, and a flared skirt that comes down over the ears and nape. `pain` opens the mouth and squeezes
 * the eyes.
 */
function head(u: Canvas, t: Tones, view: DollView, pain: boolean): void {
  const key = faceKey(t);
  if (view === 'side') {
    const cx = 15;
    u.rect(cx - 3, 16, 4, 3, t.sK); // neck
    u.rect(cx + 1, 10, 6, 2, t.sK); // brow in the shadow of the visor
    u.map(cx + 1, 12, ['SSSdWB', 'SSLLLLL', 'SsSLLs', 'SSsLLL', 'SSSBBB', ' sSsSL', ' dddd'], key);
    u.set(cx + 4, 11, t.eye); // brow, sloping down to the bridge of the nose
    u.set(cx + 5, 11, t.eye);
    if (pain) {
      u.rect(cx + 4, 12, 3, 1, t.eye);
      u.rect(cx + 4, 15, 3, 2, t.mouth);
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
    u.set(cx + 2, 5, t.hL);
    u.set(cx + 2, 6, t.hL);
    return;
  }
  const cx = 16;
  u.rect(cx - 2, 18, 4, 2, t.sK); // neck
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
    u.rect(cx - 4, 10, 8, 7, t.sL);
    u.map(cx - 4, 11, pain ? FACE_FRONT_PAIN : FACE_FRONT, key);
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
    u.rect(cx - 3, 17, 6, 1, t.sK);
  }
  u.set(cx - 2, 5, t.hL); // dull highlight, upper left of the dome
  u.set(cx - 1, 5, t.hL);
  u.set(cx - 3, 6, t.hL);
  u.set(cx - 3, 7, t.hL);
  u.rect(cx + 3, 6, 2, 3, t.hD); // darker right side
  u.set(cx + 2, 5, t.hD);
  u.set(cx + 3, 8, t.hD);
  u.set(cx + 2, 4, t.hD);
}

/** Stamps the head onto the upper body, shifted by (dx, dy), with a dark line where the jaw meets the collar. */
function putHead(u: Canvas, t: Tones, view: DollView, pain: boolean, dx = 0, dy = 0): void {
  const h = new Canvas(u.w, u.h);
  head(h, t, view, pain);
  u.stamp(h, t.edge, dx, dy);
}

// ---------------------------------------------------------------------------------------------
// Legs
// ---------------------------------------------------------------------------------------------

/**
 * Front/back legs in a wide stance: the screen-left leg is planted out to the side, the weight is on the other one.
 * legPhase lifts one foot a little.
 */
function legsFrontBack(cv: Canvas, t: Tones, p: number): void {
  const liftL = Math.round(3 * Math.max(0, p));
  const liftR = Math.round(3 * Math.max(0, -p));
  cv.rect(11, 33, 10, 5, t.u); // hips
  cv.rect(11, 37, 10, 1, t.uD);
  cv.rect(15, 35, 2, 3, t.uD);
  const bl = GROUND - liftL;
  cv.limb(13, 39, 12, bl - 4, 4, t.u); // planted leg, angled outwards
  cv.line(14, 38, 13, bl - 4, t.uD);
  cv.line(11, 38, 10, bl - 4, t.uL);
  cv.rect(9, bl - 3, 5, 4, t.boots);
  cv.rect(9, bl - 3, 5, 1, t.bootsL);
  cv.rect(9, bl - 2, 2, 1, t.bootsL);
  const br = GROUND - liftR;
  cv.rect(17, 38, 4, br - 3 - 38, t.u); // weight-bearing leg
  cv.rect(17, 38, 1, br - 3 - 38, t.uD);
  cv.rect(20, 38, 1, br - 3 - 38, t.uD);
  cv.rect(17, br - 3, 5, 4, t.boots);
  cv.rect(17, br - 3, 5, 1, t.bootsL);
  cv.rect(17, br - 2, 2, 1, t.bootsL);
}

/** Side legs: one leg forward, one back (far leg darker). Standing is a planted stance, not feet together. */
function legsSide(cv: Canvas, t: Tones, p: number): void {
  const dx = Math.round(4 * p);
  cv.rect(11, 33, 9, 4, t.u);
  const leg = (swing: number, near: boolean): void => {
    const lift = swing < 0 && p !== 0 ? 1 : 0;
    const bottom = GROUND - lift;
    const fx = 15 + swing;
    cv.limb(15, 36, fx, bottom - 4, 4, near ? t.u : t.uD);
    cv.rect(fx - 2, bottom - 3, 7, 4, near ? t.boots : t.outline);
    cv.rect(fx - 2, bottom - 3, 7, 1, t.bootsL);
    cv.rect(fx + 4, bottom - 2, 1, 2, near ? t.bootsL : t.boots);
  };
  if (p === 0) {
    leg(-3, false);
    leg(1, true);
  } else {
    leg(-dx, false);
    leg(dx, true);
  }
}

// ---------------------------------------------------------------------------------------------
// Upper bodies
// ---------------------------------------------------------------------------------------------

/** A 3x3 hand with a shadow along its lower edge. */
function hand(u: Canvas, t: Tones, x: number, y: number): void {
  u.rect(x, y, 3, 3, t.sL);
  u.rect(x, y + 2, 3, 1, t.sD);
  u.set(x + 2, y + 1, t.s);
}

/** Torso from the front or back: squared shoulders, the chest a little broader than the waist. */
function torso(u: Canvas, t: Tones): void {
  u.rect(10, 20, 12, 14, t.u);
  u.rect(9, 20, 14, 7, t.u);
  u.rect(7, 19, 18, 3, t.u);
  u.set(7, 19, 0);
  u.set(24, 19, 0);
  u.rect(8, 19, 4, 1, t.uL); // light catching the shoulders
  u.rect(21, 19, 3, 1, t.uL);
  u.rect(10, 22, 1, 10, t.uL); // left light edge
  u.rect(20, 22, 2, 11, t.uD); // right shade
  u.rect(22, 22, 1, 5, t.uD);
  u.rect(13, 18, 6, 2, t.uD); // collar
  u.rect(15, 20, 1, 12, t.uD); // button placket / back seam
  u.rect(10, 32, 12, 2, t.belt);
}

/** Upper arms with the elbows pushed out; `l` and `r` are the elbow positions. */
function upperArms(u: Canvas, t: Tones, lx: number, ly: number, rx: number, ry: number): void {
  const a = new Canvas(u.w, u.h);
  a.limb(8, 22, lx, ly, 4, t.u);
  a.line(6, 21, lx - 2, ly - 1, t.uL);
  a.limb(24, 22, rx, ry, 4, t.u);
  a.line(25, 21, rx + 1, ry - 1, t.uD);
  a.rect(6, 20, 3, 1, t.uL); // shoulder caps
  a.rect(23, 20, 2, 1, t.uL);
  u.stamp(a, t.edge);
}

/** Submachine gun carried across the body: stock at the screen-right hip, muzzle up beside the screen-left shoulder. */
function gunAcross(u: Canvas, t: Tones): void {
  const g = new Canvas(u.w, u.h);
  g.limb(25, 33, 21, 30, 3, t.woodD); // stock
  g.line(25, 32, 22, 29, t.wood);
  g.limb(16, 28, 14, 32, 2, t.mD); // magazine
  g.line(14, 28, 12, 32, t.m);
  g.limb(20, 29, 13, 24, 3, t.m); // receiver
  g.line(20, 28, 13, 23, t.mL);
  g.line(21, 30, 14, 25, t.mD);
  g.limb(12, 23, 7, 19, 2, t.m); // barrel
  g.line(10, 21, 6, 18, t.mL);
  g.rect(5, 17, 2, 2, t.mD); // muzzle
  g.set(5, 17, t.mL);
  g.set(8, 18, t.mD); // front sight
  u.stamp(g, t.edge);
}

/** Gun shouldered and pointed straight at the viewer: the muzzle ring with its black bore, receiver behind, magazine below. */
function gunAtViewer(u: Canvas, t: Tones): void {
  const g = new Canvas(u.w, u.h);
  g.rect(13, 26, 2, 7, t.mD); // magazine
  g.rect(13, 26, 1, 7, t.m);
  g.rect(9, 20, 5, 4, t.mD); // receiver, receding to the shoulder
  g.rect(9, 20, 5, 1, t.m);
  g.set(11, 19, t.mL); // rear sight
  g.map(12, 22, [' LL ', 'LKKm', 'LKKm', ' mD '], { L: t.mL, m: t.m, D: t.mD, K: t.outline });
  u.stamp(g, t.outline);
}

function frontUpper(u: Canvas, t: Tones, arms: Pose['arms']): void {
  torso(u, t);
  u.rect(17, 24, 4, 1, t.uD); // chest pocket flaps
  u.rect(11, 24, 3, 1, t.uD);
  u.rect(15, 32, 2, 2, t.buckle);
  u.set(15, 32, t.mL);
  const f = new Canvas(u.w, u.h); // forearms and hands, in front of the gun

  if (arms === 'ready') {
    putHead(u, t, 'front', false);
    upperArms(u, t, 6, 27, 26, 27);
    gunAcross(u, t);
    f.limb(5, 28, 9, 26, 3, t.uL); // support arm: forearm up to the barrel shroud
    f.rect(8, 26, 2, 1, t.uD);
    hand(f, t, 10, 23);
    f.limb(26, 29, 23, 29, 3, t.u); // trigger arm
    f.rect(22, 28, 1, 3, t.uD);
    hand(f, t, 19, 28);
  } else if (arms === 'pain') {
    // one arm clutches the ribs, the other is flung out and lets go of the gun
    f.limb(8, 22, 7, 28, 4, t.u);
    f.limb(8, 28, 13, 27, 3, t.uL);
    hand(f, t, 12, 26);
    f.rect(6, 22, 1, 7, t.uL);
    f.limb(24, 22, 27, 25, 4, t.u);
    f.rect(24, 21, 4, 1, t.uL);
    hand(f, t, 27, 23);
    f.line(30, 26, 30, 37, t.m); // dropped gun, barrel down
    f.line(31, 26, 31, 33, t.woodD);
    f.set(30, 26, t.mL);
    putHead(u, t, 'front', true);
  } else {
    // aim / fire: hunched behind the gun, muzzle straight at the viewer
    u.rect(7, 18, 5, 1, t.uL); // shoulders pulled up
    u.rect(20, 18, 5, 1, t.u);
    putHead(u, t, 'front', false, -1, 1);
    upperArms(u, t, 5, 26, 26, 27);
    gunAtViewer(u, t);
    hand(f, t, 7, 22); // trigger hand beside the receiver
    f.limb(5, 27, 7, 25, 3, t.uL);
    f.limb(26, 29, 15, 28, 3, t.u); // support arm across the chest
    f.rect(14, 27, 1, 3, t.uD);
    hand(f, t, 12, 27); // support hand on the magazine housing
  }
  u.stamp(f, t.edge);
}

function backUpper(u: Canvas, t: Tones, arms: Pose['arms']): void {
  if (arms !== 'pain') {
    u.limb(22, 22, 25, 18, 2, t.m); // barrel over the screen-right shoulder
    u.rect(25, 16, 2, 2, t.mD);
    u.set(25, 16, t.mL);
    u.limb(8, 30, 5, 33, 3, t.woodD); // stock under the screen-left elbow
    u.line(8, 29, 5, 32, t.wood);
  }
  torso(u, t);
  u.line(11, 21, 15, 29, t.belt); // Y-straps
  u.line(20, 21, 16, 29, t.belt);
  u.rect(18, 28, 4, 4, t.uD); // bread bag
  u.rect(18, 28, 4, 1, t.belt);
  u.rect(11, 32, 3, 2, t.uD); // pouches
  u.rect(18, 32, 3, 2, t.uD);

  if (arms === 'pain') {
    const a = new Canvas(u.w, u.h);
    a.limb(8, 22, 4, 17, 4, t.u);
    hand(a, t, 2, 13);
    a.limb(23, 22, 27, 26, 4, t.u);
    hand(a, t, 26, 27);
    u.stamp(a, t.edge);
  } else {
    // arms bent forward around the gun: only the upper arms and elbows show
    upperArms(u, t, 6, 27, 26, 27);
    u.rect(4, 28, 3, 2, t.uD);
    u.rect(25, 28, 3, 2, t.uD);
  }
  putHead(u, t, 'back', arms === 'pain');
}

/** Gun seen from the side, pointing screen-right, at shoulder height; `dy` lowers it to the hip. */
function gunSide(u: Canvas, t: Tones, dy: number): void {
  const g = new Canvas(u.w, u.h);
  g.rect(11, 22, 5, 4, t.woodD); // stock
  g.rect(12, 22, 4, 1, t.wood);
  g.rect(16, 23, 8, 3, t.m); // receiver
  g.rect(16, 23, 8, 1, t.mL);
  g.rect(16, 25, 8, 1, t.mD);
  g.rect(24, 23, 6, 2, t.m); // barrel
  g.rect(24, 23, 6, 1, t.mL);
  g.rect(21, 26, 2, 5, t.mD); // magazine
  g.rect(21, 26, 1, 5, t.m);
  g.rect(24, 25, 4, 1, t.woodD); // handguard underside
  g.set(29, 22, t.mD); // front sight
  u.stamp(g, t.edge, 0, dy);
}

function sideUpper(u: Canvas, t: Tones, arms: Pose['arms']): void {
  const ready = arms === 'ready';
  // far arm (behind the torso)
  if (ready) u.limb(16, 23, 23, 28, 3, t.uD);
  else if (arms === 'pain') u.limb(13, 21, 9, 15, 3, t.uD);
  else u.limb(15, 22, 21, 26, 3, t.uD);
  // torso
  u.rect(11, 19, 9, 15, t.u);
  u.rect(11, 20, 2, 12, t.uD);
  u.rect(18, 20, 2, 12, t.uL);
  u.rect(11, 32, 9, 2, t.belt);
  u.rect(18, 32, 2, 2, t.buckle);
  u.rect(15, 29, 3, 3, t.belt); // ammo pouch
  u.rect(15, 29, 3, 1, t.uD);
  u.rect(13, 18, 6, 2, t.uD); // collar
  const a = new Canvas(u.w, u.h); // near arm and hands
  if (arms === 'pain') {
    putHead(u, t, 'side', true);
    a.limb(15, 21, 10, 16, 4, t.uL); // near arm thrown back, hand open
    hand(a, t, 7, 12);
  } else {
    putHead(u, t, 'side', false, 1, 0); // head thrust forward
    gunSide(u, t, ready ? 5 : 0);
    if (ready) {
      // gun levelled at the hip: elbow back, forearm along the stock
      a.limb(15, 22, 13, 27, 4, t.u);
      a.rect(14, 20, 3, 1, t.uL);
      a.rect(15, 21, 1, 5, t.uL);
      a.limb(13, 28, 16, 29, 3, t.uL);
      hand(a, t, 17, 29);
      hand(a, t, 24, 29); // support hand under the handguard
    } else {
      a.limb(15, 22, 17, 29, 4, t.uL); // elbow down, forearm up to the grip
      a.limb(17, 29, 20, 26, 3, t.uL);
      a.rect(14, 22, 1, 6, t.uD);
      hand(a, t, 19, 25);
      hand(a, t, 24, 24);
    }
  }
  u.stamp(a, t.edge);
}

/** Muzzle flash, painted after the outline so it keeps its own colours. */
function muzzleFlash(cv: Canvas, t: Tones, cx: number, cy: number, big = 1): void {
  cv.ellipse(cx, cy, 3 * big, 3 * big, t.f3);
  cv.line(Math.round(cx - 4 * big), Math.floor(cy), Math.round(cx + 4 * big), Math.floor(cy), t.f3);
  cv.line(Math.floor(cx), Math.round(cy - 4 * big), Math.floor(cx), Math.round(cy + 4 * big), t.f3);
  cv.ellipse(cx, cy, 2 * big, 2 * big, t.f2);
  cv.ellipse(cx, cy, 1, 1, t.f1);
}

// ---------------------------------------------------------------------------------------------
// Death
// ---------------------------------------------------------------------------------------------

function deathFrame(cv: Canvas, t: Tones, stage: 0 | 1 | 2 | 3, view: DollView): void {
  const u = new Canvas(cv.w, cv.h);
  if (stage === 0) {
    // stagger: leaning back, one arm flung wide, the gun falling away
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
    u.rect(9, 28, 4, 1, t.uL);
    u.rect(11, 30, 1, 8, t.uL);
    u.rect(19, 30, 3, 10, t.uD);
    u.rect(10, 40, 12, 2, t.belt);
    u.rect(15, 40, 2, 2, t.buckle);
    u.rect(13, 27, 6, 2, t.uD);
    // one hand pressed to the wound, the other arm hanging
    const a = new Canvas(cv.w, cv.h);
    a.limb(8, 31, 7, 36, 4, t.u);
    a.limb(8, 37, 13, 35, 3, t.uL);
    hand(a, t, 13, 34);
    a.rect(22, 29, 4, 11, t.u);
    a.rect(25, 31, 1, 9, t.uD);
    hand(a, t, 23, 40);
    u.stamp(a, t.edge);
    u.rect(14, 37, 3, 2, t.blood);
    // drop the head onto the shoulders (rows 18.. -> 27..) and tilt it forward
    putHead(u, t, view === 'back' ? 'back' : 'front', true, 1, 9);
    cv.blit(u, () => 0);
    return;
  }
  if (stage === 2) {
    // falling backwards: body slanted across the frame
    const g = u;
    g.limb(23, 41, 29, 44, 4, t.uD); // far leg
    g.rect(28, 42, 4, 4, t.boots);
    g.limb(21, 40, 28, 46, 5, t.u); // near leg
    g.rect(27, 43, 5, 4, t.boots);
    g.rect(27, 43, 5, 1, t.bootsL);
    g.limb(11, 33, 20, 40, 8, t.u); // torso
    g.limb(11, 31, 18, 37, 2, t.uL);
    g.limb(14, 42, 20, 35, 2, t.belt);
    g.limb(10, 38, 4, 43, 3, t.uD); // arms thrown up and back
    g.rect(2, 41, 3, 3, t.sL);
    g.limb(13, 29, 7, 24, 3, t.u);
    g.rect(4, 21, 3, 3, t.sL);
    g.rect(4, 23, 3, 1, t.sD);
    g.ellipse(8, 31, 5.5, 5.5, t.h); // helmet, tilted back
    g.ellipse(11, 35, 3, 3, t.sL);
    g.rect(9, 36, 2, 2, t.s);
    g.rect(10, 35, 3, 1, t.eye); // eyes shut
    g.rect(11, 37, 2, 1, t.mouth); // mouth open
    g.limb(6, 33, 12, 33, 2, t.hD); // visor edge
    g.limb(4, 34, 5, 38, 2, t.hD); // skirt flaring behind the head
    g.line(4, 28, 7, 26, t.hL);
    // gun flying out of the hands
    g.limb(3, 17, 9, 14, 2, t.m);
    g.line(3, 16, 8, 13, t.mL);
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
  cv.rect(13, 41, 2, 5, t.s); // face turned up
  cv.rect(13, 41, 2, 1, t.sL);
  cv.set(13, 42, t.eye);
  cv.set(13, 44, t.eye);
  cv.set(14, 45, t.sD);
  cv.limb(17, 44, 21, 46, 3, t.uL); // arm along the body
  cv.rect(21, 45, 3, 2, t.sL);
  // gun lying on the floor in front of the body
  cv.rect(14, 46, 10, 1, t.mD);
  cv.rect(13, 46, 3, 1, t.woodD);
}

// ---------------------------------------------------------------------------------------------
// drawDoll
// ---------------------------------------------------------------------------------------------

/**
 * Draws a humanoid from primitives (rects, ellipses, lines, pixel maps) into a `spec.w` x `spec.h` sprite.
 * The figure stands on the bottom row; a 1 px outline in the `outline` tone is added around the silhouette and
 * overlapping parts are kept apart by a line in the darkest uniform tone.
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
    if (view === 'front') muzzleFlash(cv, t, 14, 24, 1.4);
    else if (view === 'side') muzzleFlash(cv, t, 30, 23.5, 0.7);
  }
  return { w: cv.w, h: cv.h, px: cv.px };
}
