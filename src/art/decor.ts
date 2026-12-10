import type { DecorSprite } from '../level/types';
import { C } from './palette';
import { Canvas } from './paperdoll';
import type { Sprite } from './paperdoll';

/**
 * Decor sprites (R15b2, R15b2b): bunker furniture drawn from primitives on the shared palette at the pixel density of
 * the enemies and pickups (48 px per 0.9 wall heights, about 27 px per metre). Each sprite is a billboard drawn
 * square-on with no perspective. Table, locker and bunk have a front, a side and a back view, picked by the renderer
 * from the object's facing and the camera like an enemy's views; the barrel is round and has one. The side view is
 * drawn with the object's front towards screen-right (the renderer mirrors it for the other side), and each view's
 * frame is as wide as the face it shows. All views of one object have the same height. Light comes from the upper
 * left: lit top edges and left sides, shaded right sides. Every sprite is outlined, which takes one pixel on each side
 * of the frame; the bottom outline row rests on the floor. Openings (under the table, between the bunk tiers) are at
 * least 5 px wide, because the outline closes anything narrower than 3 px.
 */
export type DecorView = 'front' | 'side' | 'back';
export type DecorViews = Readonly<Record<DecorView, Sprite>>;
/** Decor kinds that look different from different sides. */
export type DirectionalDecor = Exclude<DecorSprite, 'barrel'>;
export type DecorArt = Readonly<Record<DirectionalDecor, DecorViews> & { barrel: Sprite }>;

type Size = readonly [number, number];

/** Frame size [w, h] of each decor sprite in sprite pixels, outline included; per view for the directional kinds. */
export const DECOR_SIZE: Readonly<Record<DirectionalDecor, Readonly<Record<DecorView, Size>>> & { barrel: Size }> = {
  table: { front: [34, 28], side: [20, 28], back: [34, 28] },
  barrel: [19, 27],
  locker: { front: [26, 51], side: [14, 51], back: [26, 51] },
  bunk: { front: [48, 41], side: [24, 41], back: [48, 41] },
};

const VIEWS: readonly DecorView[] = ['front', 'side', 'back'];

/** Frame height of a decor kind in sprite pixels; the same for all its views. */
export function decorFrameHeight(kind: DecorSprite): number {
  return kind === 'barrel' ? DECOR_SIZE.barrel[1] : DECOR_SIZE[kind].front[1];
}

/** Every sprite of a kind with its declared frame size: front, side and back, or the barrel's single view. */
export function decorFrames(art: DecorArt, kind: DecorSprite): { view: DecorView | 'single'; sprite: Sprite; size: Size }[] {
  if (kind === 'barrel') return [{ view: 'single', sprite: art.barrel, size: DECOR_SIZE.barrel }];
  return VIEWS.map((view) => ({ view, sprite: art[kind][view], size: DECOR_SIZE[kind][view] }));
}

/** A blank canvas of the given frame size whose drawing origin leaves the one-pixel outline margin. */
function canvas([w, h]: Size): Canvas {
  return new Canvas(w, h, 1, 1);
}

function finish(cv: Canvas): Sprite {
  cv.outline(C.outline);
  return { w: cv.w, h: cv.h, px: cv.px };
}

/** Row of the table top's lit surface; the top is 21 px above the floor in every view. */
const TABLE_TOP = 5;

/** Tin mug, 3 x 3 with its handle on the given side, standing on the table top. */
function mug(cv: Canvas, x: number, handle: 'left' | 'right'): void {
  cv.rect(x, 2, 3, 3, C.metal);
  cv.rect(x, 2, 1, 3, C.metalLight);
  cv.set(handle === 'right' ? x + 3 : x - 1, 3, C.metal);
}

/** Dark bottle, 3 px wide, standing on the table top. */
function bottle(cv: Canvas, x: number): void {
  cv.rect(x + 1, 0, 1, 2, C.uniform);
  cv.rect(x, 2, 3, 3, C.uniformDark);
  cv.rect(x, 2, 1, 3, C.uniformLight);
}

/**
 * Table, long side: a scrubbed plank top on square legs with a low stretcher, waist high, with a tin mug and a dark
 * bottle left on it so it reads as a guards' table and not as a bench. The table is the same from both long sides, so
 * the back differs from the front only in what stands on it: seen from behind, mug and bottle swap ends and the
 * plank joints are mirrored.
 */
function tableLong(back: boolean): Sprite {
  const cv = canvas(DECOR_SIZE.table.front);
  const top = TABLE_TOP;
  // Legs, lit on the left.
  for (const x of [2, 27]) {
    cv.rect(x, top + 3, 3, 18, C.woodDark);
    cv.rect(x, top + 3, 1, 18, C.wood);
  }
  // Stretcher between the legs.
  cv.rect(5, 19, 22, 1, C.wood);
  cv.rect(5, 20, 22, 1, C.woodDark);
  // Apron in the shadow of the top.
  cv.rect(2, top + 3, 28, 3, C.woodDark);
  cv.rect(5, top + 5, 22, 1, C.belt);
  // Top: the lit surface, then the plank edge with a few joints.
  cv.rect(0, top, 32, 1, C.smock);
  cv.rect(0, top + 1, 32, 2, C.wood);
  cv.rect(0, top + 2, 32, 1, C.beltLight);
  for (const x of back ? [11, 22] : [9, 20]) cv.rect(x, top + 1, 1, 2, C.woodDark);
  if (back) {
    mug(cv, 23, 'left');
    bottle(cv, 9);
  } else {
    mug(cv, 6, 'right');
    bottle(cv, 20);
  }
  return finish(cv);
}

/**
 * Table, short end, with its front to the right: the same top, apron and legs, 18 px deep, the end rail of the
 * stretcher frame between the legs and the end grain of three planks. The bottle stands towards the back, the mug
 * towards the front.
 */
function tableEnd(): Sprite {
  const cv = canvas(DECOR_SIZE.table.side);
  const top = TABLE_TOP;
  const W = 18;
  for (const x of [1, W - 4]) {
    cv.rect(x, top + 3, 3, 18, C.woodDark);
    cv.rect(x, top + 3, 1, 18, C.wood);
  }
  // End rail of the stretcher frame.
  cv.rect(4, 19, W - 8, 1, C.wood);
  cv.rect(4, 20, W - 8, 1, C.woodDark);
  // Apron in the shadow of the top.
  cv.rect(1, top + 3, W - 2, 3, C.woodDark);
  cv.rect(4, top + 5, W - 8, 1, C.belt);
  // Top: the lit surface, then the end grain of the planks.
  cv.rect(0, top, W, 1, C.smock);
  cv.rect(0, top + 1, W, 2, C.wood);
  cv.rect(0, top + 2, W, 1, C.beltLight);
  for (const x of [5, 11]) cv.rect(x, top + 1, 1, 2, C.woodDark);
  bottle(cv, 3);
  mug(cv, 11, 'right');
  return finish(cv);
}

/** 3 x 5 stencil digits for the drum. */
const DIGITS: Readonly<Record<string, readonly string[]>> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '7': ['###', '..#', '.#.', '.#.', '.#.'],
};

/**
 * Barrel: a grey-green steel drum, hip to chest high, with two rolled ribs, a recessed lid and a stencilled "07".
 * The shading runs in vertical bands so it reads as a cylinder.
 */
function barrel(): Sprite {
  const cv = canvas(DECOR_SIZE.barrel);
  const W = 17;
  const H = 25;
  const band = (x: number): number => {
    if (x <= 1) return C.uniformDark;
    if (x <= 3) return C.uniform;
    if (x <= 6) return C.uniformLight;
    if (x <= 11) return C.uniform;
    if (x <= 14) return C.uniformDark;
    return C.uniformDeep;
  };
  for (let y = 0; y < H; y++) {
    // Rounded top and bottom.
    const inset = y === 0 || y === H - 1 ? 2 : y === 1 || y === H - 2 ? 1 : 0;
    for (let x = inset; x < W - inset; x++) cv.set(x, y, band(x));
  }
  // Lid: a lit rim over a dark recess.
  cv.rect(2, 0, 13, 1, C.uniformLight);
  cv.rect(2, 1, 13, 1, C.helmetDark);
  // Ribs: a lit roll with its shadow below.
  for (const y of [8, 16]) {
    for (let x = 0; x < W; x++) cv.set(x, y, x <= 11 ? C.uniformLight : C.uniform);
    cv.rect(0, y + 1, W, 1, C.uniformDeep);
  }
  // Stencil between the ribs.
  cv.map(5, 10, DIGITS['0']!, { '#': C.smockLight });
  cv.map(9, 10, DIGITS['7']!, { '#': C.smockLight });
  // Rust along the foot.
  for (const [x, y] of [
    [3, 22],
    [4, 23],
    [8, 23],
    [9, 22],
    [12, 23],
  ] as const) {
    cv.set(x, y, C.belt);
  }
  return finish(cv);
}

/** The steel carcass shared by every locker view, `W` px wide: body, lit left edge, shaded right, cap, plinth. */
function lockerBody(cv: Canvas, W: number): void {
  cv.rect(0, 0, W, 47, C.metal);
  cv.rect(0, 0, 1, 47, C.coatLight);
  cv.rect(W - 2, 2, 2, 45, C.bootsLight);
  // Cap.
  cv.rect(0, 0, W, 1, C.coatLight);
  cv.rect(0, 1, W, 1, C.metalDark);
  // Plinth, set back.
  cv.rect(1, 47, W - 2, 2, C.metalDark);
}

/**
 * Locker front: a two-door steel cabinet a little taller than a man and below the ceiling. Vent slits near the top,
 * a card holder and a handle on each door, a dark plinth, rust specks low on the doors.
 */
function lockerFront(): Sprite {
  const cv = canvas(DECOR_SIZE.locker.front);
  const W = 24;
  lockerBody(cv, W);
  // Seam between the doors: a dark gap, then the lit edge of the right door.
  cv.rect(11, 2, 1, 45, C.metalDark);
  cv.rect(12, 2, 1, 45, C.coatLight);
  for (const x of [2, 14]) {
    // Vent slits.
    for (const y of [5, 7, 9]) cv.rect(x + 1, y, 6, 1, C.metalDark);
    // Card holder.
    cv.rect(x + 2, 13, 4, 2, C.smockLight);
    cv.rect(x + 2, 15, 4, 1, C.bootsLight);
    // Pressed panel line low on the door.
    cv.rect(x, 36, 8, 1, C.bootsLight);
  }
  // Handles beside the seam.
  for (const x of [9, 14]) {
    cv.rect(x, 22, 1, 5, C.metalLight);
    cv.set(x, 27, C.metalDark);
  }
  // Rust.
  cv.rect(18, 41, 1, 2, C.belt);
  cv.set(19, 44, C.belt);
  cv.set(16, 45, C.belt);
  cv.set(4, 44, C.belt);
  return finish(cv);
}

/**
 * Locker side, with its front to the right: a plain steel panel half as deep as the cabinet is wide. The doors show
 * only as their edge, a dark gap two pixels in from the front with two hinges on it; the pressed line low on the
 * panel is at the height of the one on the doors.
 */
function lockerSide(): Sprite {
  const cv = canvas(DECOR_SIZE.locker.side);
  const W = 12;
  lockerBody(cv, W);
  // Door edge: the gap between carcass and door, then the door's thickness in the shade.
  cv.rect(W - 3, 2, 1, 45, C.metalDark);
  // Hinges across the gap.
  for (const y of [7, 38]) cv.rect(W - 4, y, 3, 2, C.coatLight);
  for (const y of [9, 40]) cv.rect(W - 4, y, 3, 1, C.metalDark);
  // Pressed panel line.
  cv.rect(2, 36, W - 6, 1, C.bootsLight);
  // Rust.
  cv.set(3, 44, C.belt);
  cv.set(5, 45, C.belt);
  cv.set(2, 41, C.belt);
  return finish(cv);
}

/**
 * Locker back: one plain steel sheet, no doors, vents, card holders or handles. Two pressed stiffening ribs cross
 * it, it is riveted to the frame at the corners and the rib ends, and it rusts along the foot.
 */
function lockerBack(): Sprite {
  const cv = canvas(DECOR_SIZE.locker.back);
  const W = 24;
  lockerBody(cv, W);
  // Stiffening ribs: a lit roll with its shadow below.
  for (const y of [15, 31]) {
    cv.rect(2, y, W - 5, 1, C.coatLight);
    cv.rect(2, y + 1, W - 5, 1, C.bootsLight);
  }
  // Rivets.
  for (const y of [4, 15, 31, 44]) {
    cv.set(2, y, C.metalDark);
    cv.set(W - 4, y, C.metalDark);
  }
  // Rust along the foot.
  cv.rect(6, 43, 1, 2, C.belt);
  cv.set(7, 45, C.belt);
  cv.set(15, 44, C.belt);
  cv.set(17, 45, C.belt);
  cv.set(11, 45, C.belt);
  return finish(cv);
}

interface BunkTone {
  tick: number;
  tickDark: number;
  blanket: number;
  blanketDark: number;
  fold: number;
  pillow: number;
  pillowDark: number;
}

const BUNK_UPPER: BunkTone = {
  tick: C.smockLight,
  tickDark: C.smock,
  blanket: C.uniform,
  blanketDark: C.uniformDark,
  fold: C.uniformLight,
  pillow: C.eyeWhite,
  pillowDark: C.coatLight,
};

/** The lower tier lies in the shadow of the upper one. */
const BUNK_LOWER: BunkTone = {
  tick: C.smock,
  tickDark: C.smockDark,
  blanket: C.uniformDark,
  blanketDark: C.uniformDeep,
  fold: C.uniform,
  pillow: C.coatLight,
  pillowDark: C.metal,
};

/** Mattress rows of the two tiers; the side rail lies 4 rows below each. */
const BUNK_TIERS: readonly (readonly [number, BunkTone])[] = [
  [6, BUNK_UPPER],
  [24, BUNK_LOWER],
];

/** The two tubular posts of a bunk view `W` px wide, 39 px high. */
function bunkPosts(cv: Canvas, W: number): void {
  for (const x of [0, W - 2]) {
    cv.rect(x, 0, 1, 39, C.metal);
    cv.rect(x + 1, 0, 1, 39, C.bootsLight);
    cv.set(x, 0, C.coatLight);
  }
}

/**
 * Bunk, long side: a two-tier steel bed, lower than the locker (posts 39 px, about 1.45 m). Tubular posts and side
 * rails, striped mattresses, a pillow at one end, grey-green blankets. From the front the pillows are at the left
 * end and the lower blanket hangs over the rail; from the back the pillows are at the right end and both blankets
 * are tucked in, so the rail runs clear.
 */
function bunkLong(back: boolean): Sprite {
  const cv = canvas(DECOR_SIZE.bunk.front);
  const W = 46;
  bunkPosts(cv, W);
  /** A rect given in front-view columns, mirrored between the posts for the back view. */
  const r = (x: number, y: number, w: number, h: number, c: number): void => cv.rect(back ? W - x - w : x, y, w, h, c);
  for (const [y, tone] of BUNK_TIERS) {
    // Mattress with ticking stripes.
    r(2, y, 42, 1, tone.tick);
    r(2, y + 1, 42, 3, tone.tickDark);
    for (let x = 4; x < 16; x += 3) r(x, y + 1, 1, 3, tone.tick);
    // Blanket, tucked over two thirds, with a turned-down hem.
    r(16, y - 1, 28, 1, tone.fold);
    r(16, y, 28, 4, tone.blanket);
    r(16, y - 1, 2, 5, tone.fold);
    r(24, y + 2, 9, 1, tone.blanketDark);
    r(36, y + 1, 6, 1, tone.blanketDark);
    // Pillow.
    r(4, y - 3, 7, 1, tone.pillow);
    r(3, y - 2, 9, 1, tone.pillow);
    r(3, y - 1, 9, 1, tone.pillowDark);
    // Side rail.
    r(2, y + 4, 42, 1, C.metal);
    r(2, y + 5, 42, 1, C.metalDark);
  }
  if (!back) {
    // The lower blanket hangs over the front rail.
    cv.rect(27, 28, 12, 4, C.uniformDark);
    cv.rect(27, 32, 10, 1, C.uniformDark);
    cv.rect(27, 28, 1, 5, C.uniform);
    cv.rect(32, 29, 1, 3, C.uniformDeep);
  }
  return finish(cv);
}

/**
 * Bunk, end frame, with its front to the right: the same posts 22 px apart, a top bar and a bar between the tiers,
 * and the end of each tier between them: the mattress end with its ticking stripes under the blanket's edge, on the
 * end rail. The lower blanket that hangs over the front rail shows as a flap at the front post.
 */
function bunkEnd(): Sprite {
  const cv = canvas(DECOR_SIZE.bunk.side);
  const W = 22;
  // End-frame bars: under the post tops and between the tiers.
  for (const y of [1, 16]) {
    cv.rect(2, y, W - 4, 1, C.metal);
    cv.rect(2, y + 1, W - 4, 1, C.metalDark);
  }
  for (const [y, tone] of BUNK_TIERS) {
    // Blanket edge over the mattress end.
    cv.rect(2, y - 1, W - 4, 1, tone.fold);
    cv.rect(2, y, W - 4, 2, tone.blanket);
    cv.rect(2, y + 2, W - 4, 2, tone.tickDark);
    for (let x = 4; x < W - 3; x += 3) cv.rect(x, y + 2, 1, 2, tone.tick);
    // End rail.
    cv.rect(2, y + 4, W - 4, 1, C.metal);
    cv.rect(2, y + 5, W - 4, 1, C.metalDark);
  }
  bunkPosts(cv, W);
  // The lower blanket hanging over the front rail, seen edge-on at the front post.
  cv.rect(W - 4, 26, 4, 7, C.uniformDark);
  cv.rect(W - 4, 26, 1, 7, C.uniform);
  cv.rect(W - 1, 27, 1, 6, C.uniformDeep);
  return finish(cv);
}

/** Front, side and back views of table, locker and bunk, and the barrel's single view. */
export function buildDecor(): DecorArt {
  return {
    table: { front: tableLong(false), side: tableEnd(), back: tableLong(true) },
    barrel: barrel(),
    locker: { front: lockerFront(), side: lockerSide(), back: lockerBack() },
    bunk: { front: bunkLong(false), side: bunkEnd(), back: bunkLong(true) },
  };
}
