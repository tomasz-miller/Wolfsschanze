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
  | 'beltLight'
  | 'trousers'
  | 'trousersLight'
  | 'trousersDark'
  | 'pack'
  | 'packLight'
  | 'flashCore'
  | 'flashMid'
  | 'flashEdge';

/**
 * What the figure carries, which also decides its poses:
 * - `guard`: a pistol in one hand at the low ready, and a holster on the belt;
 * - `soldier`: a heavier man with a long machine gun across the body in both hands, ammunition belts round the neck,
 *   a pack with a bedroll, and a band round the helmet cover.
 */
export type DollKit = 'guard' | 'soldier';

export interface DollSpec {
  /** At least 32 x 48; a larger frame gets the figure centred on its bottom edge. */
  w: number;
  h: number;
  /** Palette indices. The seven main tones are required; the extras default to the shared palette ramps. */
  colors: Record<ColorKey, number> & Partial<Record<ExtraColorKey, number>>;
  /** Defaults to `guard`. */
  kit?: DollKit;
}

export interface Pose {
  /** -1..1: which leg is forward (side view) or lifted (front/back view); 0 = standing. */
  legPhase: number;
  /**
   * 'ready' = standing and walking with the weapon at the ready. 'aim' and 'fire' exist for the front view only (the
   * renderer draws shoot frames from the front); the other views draw them as 'ready'.
   */
  arms: 'ready' | 'aim' | 'fire' | 'pain';
  /** 0 = stagger, 1 = kneel, 2 = falling, 3 = lying on the floor. When set, `arms` is ignored. */
  deathStage?: 0 | 1 | 2 | 3;
}

export type DollView = 'front' | 'side' | 'back';

/** Resolved tones used by the drawing code. */
interface Tones {
  kit: DollKit;
  /** Extra half-width of the torso and legs in pixels (the soldier's heavier build). */
  b: number;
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
  beltL: number;
  buckle: number;
  /** Trousers; the tunic tones unless the spec says otherwise. */
  l: number;
  lL: number;
  lD: number;
  pack: number;
  packL: number;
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
  const kit = spec.kit ?? 'guard';
  return {
    kit,
    b: kit === 'soldier' ? 1 : 0,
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
    beltL: c.beltLight ?? C.beltLight,
    buckle: c.accent,
    l: c.trousers ?? c.uniform,
    lL: c.trousersLight ?? c.uniformLight ?? C.uniformLight,
    lD: c.trousersDark ?? c.uniformDark,
    pack: c.pack ?? c.uniformDark,
    packL: c.packLight ?? c.uniform,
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
  /**
   * (ox, oy) is where the drawing origin lies in the pixel grid: `set(0, 0)` paints pixel (ox, oy). It lets a figure
   * designed for one frame size be drawn into a larger frame without touching its coordinates.
   */
  constructor(
    readonly w: number,
    readonly h: number,
    readonly ox = 0,
    readonly oy = 0,
  ) {
    this.px = new Uint8Array(w * h);
  }

  /** A blank canvas of the same size and origin. */
  layer(): Canvas {
    return new Canvas(this.w, this.h, this.ox, this.oy);
  }

  set(x: number, y: number, c: number): void {
    this.rset(x + this.ox, y + this.oy, c);
  }

  get(x: number, y: number): number {
    return this.rget(x + this.ox, y + this.oy);
  }

  /** Raw pixel access, ignoring the origin. */
  private rset(x: number, y: number, c: number): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.px[y * this.w + x] = c;
  }

  private rget(x: number, y: number): number {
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

  /**
   * Copies the non-transparent pixels of `src` (same size and origin), shifting each row by dx(y) and everything by
   * dy; `y` is the row in drawing coordinates.
   */
  blit(src: Canvas, dxOfRow: (y: number) => number, dy = 0): void {
    for (let y = 0; y < src.h; y++) {
      const shift = dxOfRow(y - src.oy);
      for (let x = 0; x < src.w; x++) {
        const c = src.px[y * src.w + x]!;
        if (c !== 0) this.rset(x + shift, y + dy, c);
      }
    }
  }

  /**
   * Composites `src` (same size and origin) over this canvas, shifted by (dx, dy). Where the edge of `src` lies over pixels that are already
   * painted, a 1 px line in `edge` is drawn first, so overlapping parts (arm over torso, gun over chest) stay apart.
   */
  stamp(src: Canvas, edge: number, dx = 0, dy = 0): void {
    for (let y = 0; y < src.h; y++) {
      for (let x = 0; x < src.w; x++) {
        if (src.px[y * src.w + x] !== 0) continue;
        if (!(src.rget(x - 1, y) || src.rget(x + 1, y) || src.rget(x, y - 1) || src.rget(x, y + 1))) continue;
        if (this.rget(x + dx, y + dy) !== 0) this.rset(x + dx, y + dy, edge);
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
        if (this.rget(x - 1, y) || this.rget(x + 1, y) || this.rget(x, y - 1) || this.rget(x, y + 1)) {
          add.push(y * this.w + x);
        }
      }
    }
    for (const i of add) this.px[i] = c;
  }
}

/** The figure is designed in a 32 x 48 box and stands on row GROUND; the outline takes the row below. */
const DOLL_W = 32;
const DOLL_H = 48;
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
    u.map(cx + 1, 12, ['SSSdWB', 'SSLLLLL', 'SsSLLs', 'SSsLLL', 'SSSLBB', ' sSSLL', ' dddd'], key);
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
    u.line(cx, 13, cx + 2, 16, t.hD); // chin strap, ending under the jaw
    u.set(cx + 1, 5, t.hL); // dull highlight on the upper front of the dome
    u.set(cx + 2, 5, t.hL);
    u.set(cx + 2, 6, t.hL);
    helmetBand(u, t);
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
    // The dome runs straight into the skirt over the back of the head; the rim flares, then tucks in at the nape.
    u.rect(cx - 6, 10, 12, 5, t.h);
    u.rect(cx - 6, 10, 1, 4, t.hL);
    u.rect(cx + 3, 10, 3, 5, t.hD);
    u.rect(cx - 6, 14, 12, 1, t.hD);
    u.rect(cx - 7, 15, 14, 1, t.hD); // flared lower edge
    u.rect(cx - 5, 16, 10, 1, t.hD); // tapering at the nape
    u.set(cx - 5, 16, t.h);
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
  helmetBand(u, t);
}

/** The soldier's helmet cover is held by a dark band just above the rim; `u` holds nothing but the head. */
function helmetBand(u: Canvas, t: Tones): void {
  if (t.kit !== 'soldier') return;
  for (let x = 0; x < DOLL_W; x++) if (u.get(x, 8) !== 0) u.set(x, 8, t.beltL);
}

/** Stamps the head onto the upper body, shifted by (dx, dy), with a dark line where the jaw meets the collar. */
function putHead(u: Canvas, t: Tones, view: DollView, pain: boolean, dx = 0, dy = 0): void {
  const h = u.layer();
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
  const b = t.b;
  const liftL = Math.round(3 * Math.max(0, p));
  const liftR = Math.round(3 * Math.max(0, -p));
  cv.rect(11 - b, 33, 10 + 2 * b, 5, t.l); // hips
  cv.rect(11 - b, 37, 10 + 2 * b, 1, t.lD);
  cv.rect(15, 35, 2, 3, t.lD);
  const bl = GROUND - liftL;
  cv.limb(13 - b, 39, 12 - b, bl - 4, 4 + b, t.l); // planted leg, angled outwards
  cv.line(14, 38, 13, bl - 4, t.lD);
  cv.line(11 - b, 38, 10 - b, bl - 4, t.lL);
  cv.rect(9 - b, bl - 3, 5 + b, 4, t.boots);
  cv.rect(9 - b, bl - 3, 5 + b, 1, t.bootsL);
  cv.rect(9 - b, bl - 2, 2, 1, t.bootsL);
  const br = GROUND - liftR;
  cv.rect(17, 38, 4 + b, br - 3 - 38, t.l); // weight-bearing leg
  cv.rect(17, 38, 1, br - 3 - 38, t.lD);
  cv.rect(20 + b, 38, 1, br - 3 - 38, t.lD);
  cv.rect(17, br - 3, 5 + b, 4, t.boots);
  cv.rect(17, br - 3, 5 + b, 1, t.bootsL);
  cv.rect(17, br - 2, 2, 1, t.bootsL);
}

/** Side legs: one leg forward, one back (far leg darker). Standing is a planted stance, not feet together. */
function legsSide(cv: Canvas, t: Tones, p: number): void {
  const dx = Math.round(4 * p);
  cv.rect(11 - t.b, 33, 9 + t.b, 4, t.l);
  const leg = (swing: number, near: boolean): void => {
    const lift = swing < 0 && p !== 0 ? 1 : 0;
    const bottom = GROUND - lift;
    const fx = 15 + swing;
    cv.limb(15, 36, fx, bottom - 4, 4 + t.b, near ? t.l : t.lD);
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
// Body parts and weapons
// ---------------------------------------------------------------------------------------------

/** A 3x3 hand with a shadow along its lower edge. */
function hand(u: Canvas, t: Tones, x: number, y: number): void {
  u.rect(x, y, 3, 3, t.sL);
  u.rect(x, y + 2, 3, 1, t.sD);
  u.set(x + 2, y + 1, t.s);
}

/** Torso from the front or back: squared shoulders, the chest a little broader than the waist. */
function torso(u: Canvas, t: Tones): void {
  const b = t.b;
  u.rect(10 - b, 20, 12 + 2 * b, 14, t.u);
  u.rect(9 - b, 20, 14 + 2 * b, 7, t.u);
  u.rect(7 - b, 19, 18 + 2 * b, 3, t.u);
  u.set(7 - b, 19, 0);
  u.set(24 + b, 19, 0);
  u.rect(8 - b, 19, 4, 1, t.uL); // light catching the shoulders
  u.rect(21 + b, 19, 3, 1, t.uL);
  u.rect(10 - b, 22, 1, 10, t.uL); // left light edge
  u.rect(20 + b, 22, 2, 11, t.uD); // right shade
  u.rect(22 + b, 22, 1, 5, t.uD);
  u.rect(13, 18, 6, 2, t.uD); // collar
  u.rect(15, 20, 1, 12, t.uD); // button placket / back seam
  u.rect(10 - b, 32, 12 + 2 * b, 2, t.belt);
}

/** Upper arms with the elbows pushed out; (lx, ly) and (rx, ry) are the elbow positions. */
function upperArms(u: Canvas, t: Tones, lx: number, ly: number, rx: number, ry: number): void {
  const b = t.b;
  const a = u.layer();
  a.limb(8 - b, 22, lx, ly, 4, t.u);
  a.line(6 - b, 21, lx - 2, ly - 1, t.uL);
  a.limb(24 + b, 22, rx, ry, 4, t.u);
  a.line(25 + b, 21, rx + 1, ry - 1, t.uD);
  a.rect(6 - b, 20, 3, 1, t.uL); // shoulder caps
  a.rect(23 + b, 20, 2, 1, t.uL);
  u.stamp(a, t.edge);
}

/** Leather holster on the belt, flap up; (x, y) is its top left corner. */
function holster(u: Canvas, t: Tones, x: number, y: number): void {
  u.rect(x, y, 3, 5, t.belt);
  u.rect(x, y, 3, 1, t.beltL);
  u.set(x + 1, y + 2, t.buckle);
}

/**
 * Pistol at the low ready, seen from the front or back: it hangs from a fist whose top left corner is (hx, hy), angled
 * down and out to the side given by `dir` (-1 = screen-left). The top of the slide carries a light row so the gun
 * still reads in the dark.
 */
function pistolLow(g: Canvas, t: Tones, hx: number, hy: number, dir: 1 | -1): void {
  const x0 = dir === -1 ? hx - 1 : hx + 3;
  g.limb(x0, hy + 3, x0 + 4 * dir, hy + 6, 2, t.m);
  g.line(x0, hy + 2, x0 + 4 * dir, hy + 5, t.mL);
  g.set(x0 + 5 * dir, hy + 6, t.mD); // muzzle
  g.set(x0 + 4 * dir - (dir === -1 ? 1 : 0), hy + 6, t.mD);
  g.set(x0 + dir, hy + 5, t.mD); // trigger guard
}

const PISTOL_ROWS: readonly string[] = ['  SS ', ' mmD ', ' LmD ', ' mmD ', ' mmDD', ' mmD D', ' DDDD'];

/** The same pistol hanging muzzle-down from a fist whose top left corner is (hx, hy): a hit arm, dropped low. */
function pistolDown(g: Canvas, t: Tones, hx: number, hy: number): void {
  g.map(hx - 1, hy + 3, [...PISTOL_ROWS].reverse(), { m: t.m, L: t.mL, D: t.mD, S: t.mD });
}

/** The soldier's machine gun carried across the body: stock at the screen-right hip, muzzle above the screen-left shoulder. */
function gunAcross(u: Canvas, t: Tones): void {
  const g = u.layer();
  g.limb(27, 34, 22, 30, 3, t.woodD); // stock
  g.line(27, 33, 23, 29, t.wood);
  g.ellipse(15.5, 30.5, 2.6, 2.6, t.mD); // drum under the receiver
  g.set(14, 29, t.m);
  g.set(15, 29, t.m);
  g.set(14, 30, t.m);
  g.limb(21, 29, 13, 23, 3, t.m); // receiver
  g.line(21, 28, 13, 22, t.mL);
  g.line(22, 30, 14, 24, t.mD);
  g.limb(12, 22, 4, 15, 2, t.m); // barrel in its perforated jacket
  g.line(11, 20, 3, 14, t.mL);
  for (let k = 0; k < 4; k++) g.set(11 - 2 * k, 22 - 2 * k + (k % 2), t.mD);
  g.rect(1, 12, 3, 3, t.mD); // flash hider
  g.set(1, 12, t.mL);
  g.set(6, 15, t.mD); // front sight
  u.stamp(g, t.edge);
}

/** The machine gun shouldered and pointed straight at the viewer: muzzle ring and bore, receiver behind, drum below. */
function gunAtViewer(u: Canvas, t: Tones): void {
  const g = u.layer();
  g.ellipse(15.5, 28.5, 2.6, 2.6, t.mD); // drum
  g.set(14, 27, t.m);
  g.set(15, 27, t.m);
  g.set(14, 28, t.m);
  g.rect(9, 20, 5, 4, t.mD); // receiver, receding to the shoulder
  g.rect(9, 20, 5, 1, t.m);
  g.set(11, 19, t.mL); // rear sight
  g.map(11, 21, [' LLL ', 'LmmmL', 'LmKKm', 'LmKKm', ' mDD '], { L: t.mL, m: t.m, D: t.mD, K: t.outline });
  u.stamp(g, t.outline);
}

/** Ammunition belts hanging from the soldier's neck down both sides of the chest. */
function soldierFrontKit(u: Canvas, t: Tones): void {
  for (let y = 20; y <= 30; y++) {
    u.set(12, y, t.buckle);
    u.set(13, y, y % 2 === 0 ? t.mD : t.buckle);
    u.set(19, y, y % 2 === 0 ? t.buckle : t.mD);
    u.set(20, y, t.buckle);
  }
}

function frontUpper(u: Canvas, t: Tones, arms: Pose['arms']): void {
  const b = t.b;
  const soldier = t.kit === 'soldier';
  if (soldier) {
    u.rect(6, 17, 20, 3, t.packL); // bedroll across the top of the pack, behind the neck
    u.rect(6, 17, 20, 1, t.pack);
    u.rect(9, 17, 1, 3, t.belt);
    u.rect(22, 17, 1, 3, t.belt);
  }
  torso(u, t);
  u.rect(17, 24, 4, 1, t.uD); // chest pocket flaps
  u.rect(11, 24, 3, 1, t.uD);
  u.rect(15, 32, 2, 2, t.buckle);
  u.set(15, 32, t.mL);
  if (soldier) soldierFrontKit(u, t);
  else holster(u, t, 8, 33);
  const f = u.layer(); // forearms, hands and what they hold, in front of the body

  if (soldier) {
    if (arms === 'ready') {
      putHead(u, t, 'front', false);
      upperArms(u, t, 6 - b, 27, 26 + b, 27);
      gunAcross(u, t);
      f.limb(5 - b, 28, 9, 25, 3, t.uL); // support arm: forearm up to the barrel jacket
      f.rect(8, 25, 2, 1, t.uD);
      hand(f, t, 9, 22);
      f.limb(26 + b, 29, 24, 30, 3, t.u); // trigger arm
      f.rect(23, 29, 1, 3, t.uD);
      hand(f, t, 20, 29);
    } else if (arms === 'pain') {
      // one arm clutches the ribs, the other is flung out and lets go of the gun
      f.limb(8 - b, 22, 7 - b, 28, 4, t.u);
      f.limb(8 - b, 28, 13, 27, 3, t.uL);
      hand(f, t, 12, 26);
      f.rect(6 - b, 22, 1, 7, t.uL);
      f.limb(24 + b, 22, 26 + b, 25, 4, t.u);
      f.rect(24 + b, 21, 4, 1, t.uL);
      hand(f, t, 26 + b, 23);
      f.rect(29 + b, 25, 2, 13, t.m); // dropped gun, barrel down
      f.rect(29 + b, 25, 1, 13, t.mL);
      f.rect(29 + b, 25, 2, 5, t.woodD);
      putHead(u, t, 'front', true);
    } else {
      // aim / fire: hunched behind the gun, muzzle straight at the viewer
      u.rect(7 - b, 18, 5, 1, t.uL); // shoulders pulled up
      u.rect(20 + b, 18, 5, 1, t.u);
      putHead(u, t, 'front', false, -1, 1);
      upperArms(u, t, 5 - b, 26, 26 + b, 27);
      gunAtViewer(u, t);
      hand(f, t, 7, 22); // trigger hand beside the receiver
      f.limb(5 - b, 27, 7, 25, 3, t.uL);
      f.limb(26 + b, 29, 17, 29, 3, t.u); // support arm across the chest
      f.rect(16, 28, 1, 3, t.uD);
      hand(f, t, 17, 28); // support hand under the drum
    }
    u.stamp(f, t.edge);
    return;
  }

  // Guard: the pistol is in his right hand (screen-left); the other arm hangs with a clenched fist.
  const offArm = (): void => {
    f.limb(26, 28, 25, 32, 3, t.u);
    f.rect(26, 28, 1, 5, t.uD);
    hand(f, t, 24, 33);
  };
  if (arms === 'ready') {
    putHead(u, t, 'front', false);
    upperArms(u, t, 6, 26, 26, 27);
    offArm();
    f.limb(6, 27, 8, 27, 3, t.uL); // low ready: forearm forward at the belt, pistol angled down
    f.rect(7, 25, 1, 3, t.uD);
    pistolLow(f, t, 8, 26, -1);
    hand(f, t, 8, 26);
  } else if (arms === 'pain') {
    // the free hand clutches the ribs, the gun arm drops low beside the body
    f.limb(24, 22, 25, 28, 4, t.u);
    f.limb(24, 28, 19, 27, 3, t.u);
    f.rect(26, 22, 1, 7, t.uD);
    hand(f, t, 17, 26);
    f.limb(8, 22, 5, 28, 4, t.u); // knocked down and out
    f.rect(3, 23, 1, 6, t.uL);
    hand(f, t, 3, 30);
    pistolDown(f, t, 3, 30);
    putHead(u, t, 'front', true);
  } else {
    // aim / fire: the pistol arm straight at the viewer, the head down behind the sights
    u.rect(7, 18, 5, 1, t.uL); // gun shoulder pulled up
    putHead(u, t, 'front', false, -1, 1);
    upperArms(u, t, 7, 25, 26, 27);
    offArm();
    f.ellipse(9.5, 26, 3.5, 3.5, t.uL); // foreshortened sleeve
    f.rect(7, 28, 5, 2, t.u);
    // muzzle end of the slide with its bore, the fist wrapped round the grip below it
    f.map(7, 20, ['  D  ', ' LmD ', ' LKD ', ' LKD ', ' mmD ', 'sLLLs', 'LLLLS', 'SdSdS', ' sss '], {
      L: t.mL,
      m: t.m,
      D: t.mD,
      K: t.outline,
      s: t.sD,
      S: t.s,
      d: t.sK,
    });
    f.set(7, 24, t.mD); // trigger guard
  }
  u.stamp(f, t.edge);
}

function backUpper(u: Canvas, t: Tones, arms: Pose['arms']): void {
  const b = t.b;
  const soldier = t.kit === 'soldier';
  const pain = arms === 'pain';
  if (soldier && !pain) {
    u.limb(23, 22, 28, 14, 2, t.m); // barrel over the screen-right shoulder
    u.line(23, 21, 28, 13, t.mL);
    u.rect(28, 11, 3, 3, t.mD);
    u.set(30, 11, t.mL);
    u.limb(8 - b, 30, 4 - b, 34, 3, t.woodD); // stock under the screen-left elbow
    u.line(8 - b, 29, 4 - b, 33, t.wood);
  }
  if (!soldier && !pain) {
    pistolLow(u, t, 21, 26, 1); // low ready in front of the body: only the muzzle shows past the elbow
  }
  torso(u, t);
  u.line(11, 21, 15, 29, t.belt); // Y-straps
  u.line(20, 21, 16, 29, t.belt);
  if (soldier) {
    u.rect(10, 21, 12, 11, t.pack); // pack
    u.rect(10, 21, 1, 11, t.packL);
    u.rect(10, 24, 12, 1, t.edge); // flap
    u.rect(13, 25, 1, 3, t.belt);
    u.rect(18, 25, 1, 3, t.belt);
    u.rect(20, 22, 2, 10, t.edge);
    u.rect(7, 18, 18, 3, t.packL); // bedroll
    u.rect(7, 20, 18, 1, t.pack);
    u.rect(7, 18, 1, 3, t.pack);
    u.rect(24, 18, 1, 3, t.pack);
    u.rect(10, 18, 1, 3, t.belt);
    u.rect(21, 18, 1, 3, t.belt);
  } else {
    u.rect(18, 28, 4, 4, t.uD); // bread bag
    u.rect(18, 28, 4, 1, t.belt);
    holster(u, t, 21, 33);
  }
  u.rect(11 - b, 32, 3, 2, t.uD); // pouches
  u.rect(18 + b, 32, 3, 2, t.uD);

  if (pain) {
    const a = u.layer();
    a.limb(8 - b, 22, 4, 27, 4, t.u);
    hand(a, t, 2, 29);
    a.limb(23 + b, 22, 27, 26, 4, t.u);
    hand(a, t, 26, 27);
    u.stamp(a, t.edge);
  } else if (soldier) {
    // arms bent forward around the gun: only the upper arms and elbows show
    upperArms(u, t, 6 - b, 27, 26 + b, 27);
    u.rect(4 - b, 28, 3, 2, t.uD);
    u.rect(25 + b, 28, 3, 2, t.uD);
  } else {
    upperArms(u, t, 6, 27, 26, 27);
    u.rect(25, 28, 3, 2, t.uD); // gun arm: the elbow, the forearm is in front of the body
    const a = u.layer(); // free arm hanging, fist clenched
    a.limb(5, 28, 6, 32, 3, t.u);
    a.rect(4, 28, 1, 5, t.uL);
    hand(a, t, 5, 33);
    u.stamp(a, t.edge);
  }
  putHead(u, t, 'back', pain);
}

/** The machine gun seen from the side at the hip, pointing screen-right: stock, receiver with its drum, jacketed barrel. */
function gunSide(u: Canvas, t: Tones): void {
  const g = u.layer();
  g.rect(9, 27, 7, 4, t.woodD); // stock
  g.rect(10, 27, 6, 1, t.wood);
  g.rect(9, 29, 1, 2, 0);
  g.rect(16, 28, 8, 3, t.m); // receiver
  g.rect(16, 28, 8, 1, t.mL);
  g.rect(16, 30, 8, 1, t.mD);
  g.rect(24, 28, 7, 2, t.m); // barrel jacket
  g.rect(24, 28, 7, 1, t.mL);
  for (let x = 25; x <= 29; x += 2) g.set(x, 29, t.mD);
  g.rect(30, 27, 2, 4, t.mD); // flash hider
  g.set(30, 27, t.mL);
  g.ellipse(20.5, 32.5, 2.6, 2.6, t.mD); // drum
  g.set(19, 31, t.m);
  g.set(20, 31, t.m);
  g.set(19, 32, t.m);
  g.line(25, 30, 28, 31, t.mD); // folded bipod
  g.set(28, 27, t.mD); // front sight
  u.stamp(g, t.edge);
}

function sideUpper(u: Canvas, t: Tones, arms: Pose['arms']): void {
  const b = t.b;
  const soldier = t.kit === 'soldier';
  const pain = arms === 'pain';
  // far arm (behind the torso)
  if (pain) u.limb(13, 21, 10, 27, 3, t.uD);
  else if (soldier) u.limb(16, 23, 23, 28, 3, t.uD);
  else u.limb(15, 22, 13, 30, 3, t.uD);
  if (soldier) {
    u.rect(6, 20, 5, 11, t.pack); // pack on the back, bedroll on top
    u.rect(6, 20, 1, 11, t.edge);
    u.rect(6, 23, 5, 1, t.edge);
    u.rect(6, 17, 6, 3, t.packL);
    u.rect(6, 19, 6, 1, t.pack);
    u.rect(8, 17, 1, 3, t.belt);
  }
  // torso
  u.rect(11 - b, 19, 9 + b, 15, t.u);
  u.rect(11 - b, 20, 2, 12, t.uD);
  u.rect(18, 20, 2, 12, t.uL);
  u.rect(11 - b, 32, 9 + b, 2, t.belt);
  u.rect(18, 32, 2, 2, t.buckle);
  u.rect(13, 18, 6, 2, t.uD); // collar
  if (soldier) {
    for (let y = 20; y <= 29; y++) {
      u.set(17, y, t.buckle); // ammunition belt hanging from the neck
      u.set(18, y, y % 2 === 0 ? t.mD : t.buckle);
    }
  } else {
    u.rect(15, 29, 3, 3, t.belt); // ammo pouch
    u.rect(15, 29, 3, 1, t.uD);
    holster(u, t, 12, 33);
  }
  const a = u.layer(); // near arm, hands and what they hold
  if (pain) {
    putHead(u, t, 'side', true);
    a.limb(15, 21, 10, 26, 4, t.uL); // near arm thrown back and down
    hand(a, t, 7, 27);
  } else if (soldier) {
    putHead(u, t, 'side', false, 1, 0); // head thrust forward
    gunSide(u, t);
    // gun levelled at the hip: elbow back, forearm along the stock
    a.limb(15, 22, 13, 27, 4, t.u);
    a.rect(14, 20, 3, 1, t.uL);
    a.rect(15, 21, 1, 5, t.uL);
    a.limb(13, 28, 16, 29, 3, t.uL);
    hand(a, t, 17, 29);
    hand(a, t, 25, 30); // support hand under the barrel jacket
  } else {
    putHead(u, t, 'side', false, 1, 0);
    // pistol held up in front of the chest, forearm raised, muzzle a little above the hand
    a.limb(15, 22, 14, 28, 4, t.u);
    a.rect(14, 20, 3, 1, t.uL);
    a.rect(15, 21, 1, 6, t.uL);
    a.limb(15, 29, 20, 26, 3, t.uL);
    a.rect(19, 24, 1, 3, t.uD);
    a.map(22, 21, ['      S', 'mLmmmmm', 'mmmmmmD', 'DDDD', '  D D', '  DD'], { m: t.m, L: t.mL, D: t.mD, S: t.mD });
    hand(a, t, 21, 23);
  }
  u.stamp(a, t.edge);
}

/** Muzzle flash, painted after the outline so it keeps its own colours. */
export function muzzleFlash(cv: Canvas, c: readonly [number, number, number], cx: number, cy: number, big = 1): void {
  const [f1, f2, f3] = c;
  cv.ellipse(cx, cy, 3 * big, 3 * big, f3);
  cv.line(Math.round(cx - 4 * big), Math.floor(cy), Math.round(cx + 4 * big), Math.floor(cy), f3);
  cv.line(Math.floor(cx), Math.round(cy - 4 * big), Math.floor(cx), Math.round(cy + 4 * big), f3);
  cv.ellipse(cx, cy, 2 * big, 2 * big, f2);
  cv.ellipse(cx, cy, 1, 1, f1);
}

// ---------------------------------------------------------------------------------------------
// Death
// ---------------------------------------------------------------------------------------------

function deathFrame(cv: Canvas, t: Tones, stage: 0 | 1 | 2 | 3, view: DollView): void {
  const soldier = t.kit === 'soldier';
  const u = cv.layer();
  if (stage === 0) {
    // stagger: knocked back off balance, one arm flung wide
    legsFrontBack(cv, t, 1);
    frontUpper(u, t, 'pain');
    // lean away from the side that holds the gun, so it stays inside the frame
    const dir = soldier ? -1 : 1;
    const body = cv.layer();
    body.blit(u, (y) => dir * Math.round((3 * Math.max(0, 34 - y)) / 15));
    cv.blit(body, () => 0, 1);
    return;
  }
  if (stage === 1) {
    // on the knees: thighs on the floor, the torso sagging to one side, the head hanging
    cv.rect(9, 40, 6, 6, t.l);
    cv.rect(17, 40, 6, 6, t.l);
    cv.rect(14, 40, 1, 6, t.lD);
    cv.rect(17, 40, 1, 6, t.lD);
    cv.rect(9, 44, 6, 3, t.lD);
    cv.rect(17, 44, 6, 3, t.lD);
    cv.rect(6, 44, 4, 3, t.boots); // boots splayed out behind the knees
    cv.rect(22, 44, 4, 3, t.boots);
    cv.rect(6, 44, 4, 1, t.bootsL);
    cv.rect(22, 44, 4, 1, t.bootsL);
    u.rect(10, 29, 12, 13, t.u);
    u.rect(8, 29, 16, 3, t.u);
    u.rect(9, 29, 4, 1, t.uL);
    u.rect(11, 31, 1, 7, t.uL);
    u.rect(19, 31, 3, 9, t.uD);
    u.rect(10, 40, 12, 2, t.belt);
    u.rect(15, 40, 2, 2, t.buckle);
    u.rect(13, 28, 6, 2, t.uD);
    // one hand pressed to the wound, the other arm hanging to the floor
    const a = cv.layer();
    a.limb(8, 32, 7, 37, 4, t.u);
    a.limb(8, 38, 13, 36, 3, t.uL);
    hand(a, t, 13, 35);
    a.rect(22, 30, 4, 12, t.u);
    a.rect(25, 32, 1, 10, t.uD);
    hand(a, t, 23, 42);
    u.stamp(a, t.edge);
    u.rect(14, 38, 3, 2, t.blood);
    u.set(15, 40, t.blood);
    // the head drops onto the chest (rows 18.. -> 29..) and lolls to the side
    putHead(u, t, view === 'back' ? 'back' : 'front', true, 2, 11);
    // slump: the upper rows lean towards the hanging arm
    cv.blit(u, (y) => Math.round(Math.max(0, 40 - y) / 8));
    if (soldier) cv.rect(27, 45, 5, 2, t.mD);
    else cv.rect(27, 45, 3, 2, t.mD); // the gun on the floor beside him
    cv.set(27, 45, t.mL);
    return;
  }
  if (stage === 2) {
    // falling backwards: body slanted across the frame
    const g = u;
    g.limb(23, 41, 29, 44, 4, t.lD); // far leg
    g.rect(28, 42, 4, 4, t.boots);
    g.limb(21, 40, 28, 46, 5, t.l); // near leg
    g.rect(27, 43, 5, 4, t.boots);
    g.rect(27, 43, 5, 1, t.bootsL);
    g.limb(11, 33, 20, 40, 8, t.u); // torso
    g.limb(11, 31, 18, 37, 2, t.uL);
    g.limb(14, 42, 20, 35, 2, t.belt);
    g.limb(10, 38, 4, 43, 3, t.uD); // one arm trailing to the floor
    g.rect(2, 41, 3, 3, t.sL);
    g.limb(15, 33, 19, 36, 3, t.uL); // the other arm lying across the chest
    g.rect(20, 36, 3, 3, t.sL);
    g.rect(20, 38, 3, 1, t.sD);
    g.ellipse(8, 31, 5.5, 5.5, t.h); // helmet, tilted back
    g.ellipse(11, 35, 3, 3, t.sL);
    g.rect(9, 36, 2, 2, t.s);
    g.rect(10, 35, 3, 1, t.eye); // eyes shut
    g.rect(11, 37, 2, 1, t.mouth); // mouth open
    g.limb(6, 33, 12, 33, 2, t.hD); // visor edge
    g.limb(4, 34, 5, 38, 2, t.hD); // skirt flaring behind the head
    g.line(4, 28, 7, 26, t.hL);
    g.set(15, 37, t.blood);
    g.set(16, 37, t.blood);
    g.set(16, 38, t.blood);
    if (soldier) {
      g.limb(3, 17, 12, 13, 2, t.m); // gun flying out of the hands
      g.line(3, 16, 11, 12, t.mL);
      g.limb(12, 13, 15, 12, 2, t.woodD);
    } else {
      g.rect(2, 14, 6, 2, t.m); // pistol flying out of the hand
      g.rect(3, 14, 2, 1, t.mL);
      g.rect(2, 16, 2, 3, t.mD);
      g.set(4, 16, t.mD);
    }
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
  cv.rect(25, 42, 4, 5, t.l); // thighs
  cv.rect(25, 42, 4, 1, t.lL);
  cv.rect(25, 46, 4, 1, t.lD);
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
  // the gun on the floor in front of the body
  if (soldier) {
    cv.rect(10, 46, 14, 1, t.mD);
    cv.rect(10, 46, 4, 1, t.woodD);
    cv.rect(16, 45, 3, 1, t.mD);
  } else {
    cv.rect(17, 46, 4, 1, t.mD);
    cv.set(17, 46, t.mL);
  }
}

// ---------------------------------------------------------------------------------------------
// drawDoll
// ---------------------------------------------------------------------------------------------

/**
 * Draws a humanoid from primitives (rects, ellipses, lines, pixel maps) into a `spec.w` x `spec.h` sprite.
 * The figure is designed in a 32 x 48 box and is centred on the bottom edge of a larger frame, standing on the bottom
 * row; a 1 px outline in the `outline` tone is added around the silhouette and overlapping parts are kept apart by a
 * line in the darkest uniform tone. The death stages ignore `arms` and `legPhase`.
 */
export function drawDoll(spec: DollSpec, pose: Pose, view: DollView): Sprite {
  const t = tones(spec);
  const cv = new Canvas(spec.w, spec.h, Math.floor((spec.w - DOLL_W) / 2), spec.h - DOLL_H);

  if (pose.deathStage !== undefined) {
    deathFrame(cv, t, pose.deathStage, view);
    cv.outline(t.outline);
    return { w: cv.w, h: cv.h, px: cv.px };
  }

  const u = cv.layer();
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
  if (pose.arms === 'fire' && view === 'front') {
    const flash = [t.f1, t.f2, t.f3] as const;
    if (t.kit === 'soldier') muzzleFlash(cv, flash, 14, 24, 1.5);
    else muzzleFlash(cv, flash, 9.5, 23, 1.2);
  }
  return { w: cv.w, h: cv.h, px: cv.px };
}
