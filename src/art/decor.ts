import type { DecorSprite } from '../level/types';
import { C } from './palette';
import { Canvas } from './paperdoll';
import type { Sprite } from './paperdoll';

/**
 * Decor sprites (R15b2): bunker furniture, one frame per DecorSprite, drawn from primitives on the shared palette at
 * the pixel density of the enemies and pickups (48 px per 0.9 wall heights, about 27 px per metre). Each is a
 * billboard, so each is drawn square-on with no perspective and reads the same from every side. Light comes from the
 * upper left: lit top edges and left sides, shaded right sides. Every sprite is outlined, which takes one pixel on
 * each side of the frame; the bottom outline row rests on the floor. Openings (under the table, between the bunk
 * tiers) are at least 5 px wide, because the outline closes anything narrower than 3 px.
 */
export type DecorArt = Record<DecorSprite, Sprite>;

/** Frame size [w, h] of each decor sprite in sprite pixels, outline included. */
export const DECOR_SIZE: Readonly<Record<DecorSprite, readonly [number, number]>> = {
  table: [34, 28],
  barrel: [19, 27],
  locker: [26, 51],
  bunk: [48, 41],
};

/** A blank canvas for `kind` whose drawing origin leaves the one-pixel outline margin. */
function canvas(kind: DecorSprite): Canvas {
  const [w, h] = DECOR_SIZE[kind];
  return new Canvas(w, h, 1, 1);
}

function finish(cv: Canvas): Sprite {
  cv.outline(C.outline);
  return { w: cv.w, h: cv.h, px: cv.px };
}

/**
 * Table: a scrubbed plank top on square legs with a low stretcher, waist high (top 21 px above the floor), with a
 * tin mug and a dark bottle left on it so it reads as a guards' table and not as a bench.
 */
function table(): Sprite {
  const cv = canvas('table');
  const top = 5;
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
  for (const x of [9, 20]) cv.rect(x, top + 1, 1, 2, C.woodDark);
  // Mug.
  cv.rect(6, 2, 3, 3, C.metal);
  cv.rect(6, 2, 1, 3, C.metalLight);
  cv.set(9, 3, C.metal);
  // Bottle.
  cv.rect(21, 0, 1, 2, C.uniform);
  cv.rect(20, 2, 3, 3, C.uniformDark);
  cv.rect(20, 2, 1, 3, C.uniformLight);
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
  const cv = canvas('barrel');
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

/**
 * Locker: a two-door steel cabinet a little taller than a man and below the ceiling. Vent slits near the top, a
 * card holder and a handle on each door, a dark plinth, a rust streak low on the right door.
 */
function locker(): Sprite {
  const cv = canvas('locker');
  const W = 24;
  // Body.
  cv.rect(0, 0, W, 47, C.metal);
  cv.rect(0, 0, 1, 47, C.coatLight);
  cv.rect(W - 2, 2, 2, 45, C.bootsLight);
  // Cap.
  cv.rect(0, 0, W, 1, C.coatLight);
  cv.rect(0, 1, W, 1, C.metalDark);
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
  // Plinth, set back.
  cv.rect(1, 47, W - 2, 2, C.metalDark);
  return finish(cv);
}

/**
 * Bunk: a two-tier steel bed seen from its long side, lower than the locker (posts 39 px, about 1.45 m). Tubular
 * posts and side rails, striped mattresses, a pillow at the left end, grey-green blankets. The lower tier lies in the
 * shadow of the upper one and its blanket hangs over the rail.
 */
function bunk(): Sprite {
  const cv = canvas('bunk');
  const W = 46;
  // Posts.
  for (const x of [0, W - 2]) {
    cv.rect(x, 0, 1, 39, C.metal);
    cv.rect(x + 1, 0, 1, 39, C.bootsLight);
    cv.set(x, 0, C.coatLight);
  }
  const tier = (
    y: number,
    tone: { tick: number; tickDark: number; blanket: number; blanketDark: number; fold: number; pillow: number; pillowDark: number },
  ): void => {
    // Mattress with ticking stripes.
    cv.rect(2, y, 42, 1, tone.tick);
    cv.rect(2, y + 1, 42, 3, tone.tickDark);
    for (let x = 4; x < 16; x += 3) cv.rect(x, y + 1, 1, 3, tone.tick);
    // Blanket, tucked over the right two thirds, with a turned-down hem.
    cv.rect(16, y - 1, 28, 1, tone.fold);
    cv.rect(16, y, 28, 4, tone.blanket);
    cv.rect(16, y - 1, 2, 5, tone.fold);
    cv.rect(24, y + 2, 9, 1, tone.blanketDark);
    cv.rect(36, y + 1, 6, 1, tone.blanketDark);
    // Pillow.
    cv.rect(4, y - 3, 7, 1, tone.pillow);
    cv.rect(3, y - 2, 9, 1, tone.pillow);
    cv.rect(3, y - 1, 9, 1, tone.pillowDark);
    // Side rail.
    cv.rect(2, y + 4, 42, 1, C.metal);
    cv.rect(2, y + 5, 42, 1, C.metalDark);
  };
  tier(6, {
    tick: C.smockLight,
    tickDark: C.smock,
    blanket: C.uniform,
    blanketDark: C.uniformDark,
    fold: C.uniformLight,
    pillow: C.eyeWhite,
    pillowDark: C.coatLight,
  });
  tier(24, {
    tick: C.smock,
    tickDark: C.smockDark,
    blanket: C.uniformDark,
    blanketDark: C.uniformDeep,
    fold: C.uniform,
    pillow: C.coatLight,
    pillowDark: C.metal,
  });
  // The lower blanket hangs over the rail.
  cv.rect(27, 28, 12, 4, C.uniformDark);
  cv.rect(27, 32, 10, 1, C.uniformDark);
  cv.rect(27, 28, 1, 5, C.uniform);
  cv.rect(32, 29, 1, 3, C.uniformDeep);
  return finish(cv);
}

/** One sprite per decor kind. */
export function buildDecor(): DecorArt {
  return { table: table(), barrel: barrel(), locker: locker(), bunk: bunk() };
}
