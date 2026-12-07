import { C } from './palette';
import type { Sprite } from './paperdoll';

/**
 * The HUD portrait of Roman Mielnik "Dąb": a young, strong man seen from the front, bare-headed, chestnut hair cut
 * short with a side part, low straight brows, a square jaw with a day's stubble, a roll-neck sweater under a dark
 * work jacket. No insignia. Lit from the upper left, so his left side (our right) is in shadow.
 *
 * Five damage stages by health, a wince for each (eyes shut, teeth bared) and a dead frame, all drawn from one pixel
 * map plus small patches, on the shared palette. While he is unhurt or nearly so (stages 0 to GAZE_MAX_STAGE) he
 * also has a frame glancing to each side.
 */
export const PORTRAIT_W = 20;
export const PORTRAIT_H = 22;
export const PORTRAIT_STAGES = 5;
/** The last damage stage that still glances about (health 100-60); a hurt man looks at what is in front of him. */
export const GAZE_MAX_STAGE = 1;

/** Where he looks: -1 screen-left (his right), 0 ahead at the player, 1 screen-right. */
export type Gaze = -1 | 0 | 1;

export interface PortraitArt {
  /** One frame per damage stage: 0 clean .. 4 heavily bloodied. */
  stages: Sprite[];
  /** The same stages, wincing. */
  wince: Sprite[];
  dead: Sprite;
  /** Stages 0 .. GAZE_MAX_STAGE glancing to screen-left and to screen-right. */
  gazeLeft: Sprite[];
  gazeRight: Sprite[];
}

const KEY: Readonly<Record<string, number>> = {
  '.': C.clear,
  H: C.hairLight,
  h: C.wood,
  d: C.woodDark,
  S: C.skinLight,
  s: C.skin,
  x: C.skinShadow,
  X: C.skinDeep,
  t: C.stubble,
  e: C.eye,
  w: C.eyeWhite,
  g: C.metalLight,
  M: C.mouth,
  o: C.leatherDark,
  j: C.belt,
  J: C.beltLight,
  k: C.smock,
  K: C.smockDark,
  B: C.crimson,
  b: C.blood,
  p: C.bruise,
};

const BASE: readonly string[] = [
  '.......ddddd........',
  '.....ddhhHhhdd......',
  '....dhhhHHhhhdd.....',
  '....dhhHHhhhdhdd....',
  '....dhhhhhhsdhdd....',
  '....dhhhsSSSSsxd....',
  '....dshSSSSSSsxd....',
  '....dsdddssdddxd....',
  '....ssgesSSsegxx....',
  '....ssSSSSxSSsxx....',
  '.....sSSSSxSSsx.....',
  '.....sSsxSsxsxx.....',
  '.....sStSSSStxX.....',
  '.....xtSXXXXSxX.....',
  '.....xtsSSSSstX.....',
  '......xttsstxX......',
  '.......xsSsxX.......',
  '.....oXxxssxxXo.....',
  '...jjjKkxxxxkKjjj...',
  '.jjjjJjKkkkkKjJjjjj.',
  'jjjjjjJjKkkKjJjjjjjj',
  'jjjjjjjJjKKjJjjjjjjj',
];

/** A patch: whole rows replaced, then single pixels as [x, y, key]. */
interface Patch {
  rows?: Readonly<Record<number, string>>;
  px?: readonly (readonly [number, number, string])[];
}

/** Wounds add up: each stage keeps the ones before it. */
const WOUNDS: readonly Patch[] = [
  {},
  // 79-60: a scratch across his right cheek.
  { px: [[5, 9, 'b'], [6, 10, 'B'], [7, 11, 'B']] },
  // 59-40: a cut over his left brow, and a bruise under that eye.
  { px: [[12, 5, 'B'], [12, 6, 'B'], [13, 6, 'b'], [12, 9, 'p'], [13, 9, 'p'], [13, 10, 'p']] },
  // 39-20: the cut runs down the face, the eye swells shut, the nose bleeds.
  {
    px: [
      [11, 8, 'p'], [12, 8, 'e'], [13, 8, 'e'], [14, 8, 'p'], [14, 9, 'B'], [14, 10, 'B'], [13, 11, 'b'],
      [9, 12, 'B'], [9, 13, 'b'],
    ],
  },
  // 19-1: blood from the hairline down the other side and over the chin, teeth gritted.
  {
    rows: { 13: '.....xtewwwwetX.....' },
    px: [
      [7, 4, 'b'], [7, 5, 'B'], [6, 6, 'B'], [6, 7, 'B'], [5, 8, 'B'], [5, 9, 'B'], [5, 10, 'b'],
      [9, 14, 'B'], [9, 15, 'B'], [8, 16, 'b'], [12, 12, 'B'], [12, 13, 'b'],
    ],
  },
];

/** Eyes screwed shut under lowered brows, teeth bared, mouth corners down. Applied over a stage, under its blood. */
const WINCE: Patch = {
  rows: {
    8: '....sxeedSSdeexx....',
    13: '.....xtewwwwetX.....',
    14: '.....xesSSSSseX.....',
  },
};

/**
 * Glances. Ahead (the base map) each iris is the inner pixel of its eye, the white the outer one. Looking to a side
 * puts both irises on that side, which moves one eye only: his right eye (x 6, 7) for screen-left, his left eye
 * (x 12, 13) for screen-right.
 */
const GAZE_LEFT: Patch = { px: [[6, 8, 'e'], [7, 8, 'g']] };
const GAZE_RIGHT: Patch = { px: [[12, 8, 'g'], [13, 8, 'e']] };

/** Lids closed, mouth slack; the skin is drained by DRAIN below. */
const DEAD: Patch = {
  rows: {
    8: '....ssXXsSSsXXxx....',
    13: '.....xtsMMMMsxX.....',
  },
};

/** The colour of the dead: every skin tone one step down. */
const DRAIN: Readonly<Record<string, string>> = { S: 's', s: 'x', x: 'X', t: 'x' };

function apply(rows: string[], patch: Patch, pixelsOnly = false): void {
  if (patch.rows && !pixelsOnly) for (const [y, row] of Object.entries(patch.rows)) rows[Number(y)] = row;
  for (const [x, y, k] of patch.px ?? []) rows[y] = rows[y]!.slice(0, x) + k + rows[y]!.slice(x + 1);
}

function sprite(rows: readonly string[]): Sprite {
  const px = new Uint8Array(PORTRAIT_W * PORTRAIT_H);
  rows.forEach((row, y) => {
    if (row.length !== PORTRAIT_W) throw new Error(`portrait row ${y} is ${row.length} wide`);
    for (let x = 0; x < PORTRAIT_W; x++) {
      const c = KEY[row[x]!];
      if (c === undefined) throw new Error(`portrait row ${y}: unknown key "${row[x]}"`);
      px[y * PORTRAIT_W + x] = c;
    }
  });
  return { w: PORTRAIT_W, h: PORTRAIT_H, px };
}

/** The rows of a stage: the base, an optional expression, then every wound up to that stage on top. */
function stageRows(stage: number, expression?: Patch): string[] {
  const rows = [...BASE];
  // Row patches first (the gritted teeth of the last stage), then the expression, then the blood over both.
  for (let i = 0; i <= stage; i++) apply(rows, { rows: WOUNDS[i]!.rows });
  if (expression) apply(rows, expression);
  for (let i = 0; i <= stage; i++) apply(rows, WOUNDS[i]!, true);
  return rows;
}

export function buildPortrait(): PortraitArt {
  const stages: Sprite[] = [];
  const wince: Sprite[] = [];
  for (let s = 0; s < PORTRAIT_STAGES; s++) {
    stages.push(sprite(stageRows(s)));
    wince.push(sprite(stageRows(s, WINCE)));
  }
  const gazeLeft: Sprite[] = [];
  const gazeRight: Sprite[] = [];
  for (let s = 0; s <= GAZE_MAX_STAGE; s++) {
    gazeLeft.push(sprite(stageRows(s, GAZE_LEFT)));
    gazeRight.push(sprite(stageRows(s, GAZE_RIGHT)));
  }
  const dead = stageRows(PORTRAIT_STAGES - 1, DEAD).map((row, y) =>
    // The head only: the collar and jacket keep their colours.
    y >= 18 ? row : row.replace(/[Ssxt]/g, (k) => DRAIN[k] ?? k),
  );
  return { stages, wince, dead: sprite(dead), gazeLeft, gazeRight };
}

/** Damage stage for a health above 0: 0 for 100-80, then one per 20 points, 4 for 19-1. */
export function portraitStage(health: number): number {
  return Math.max(0, Math.min(PORTRAIT_STAGES - 1, 4 - Math.floor(health / 20)));
}

/**
 * The frame to show: dead at no health, otherwise the stage for the health, wincing or not. `gaze` turns the eyes
 * only up to stage GAZE_MAX_STAGE and never in a wince; with 0 the frames are the plain stages.
 */
export function portraitFrame(art: PortraitArt, health: number, wince: boolean, gaze: Gaze = 0): Sprite {
  if (health <= 0) return art.dead;
  const stage = portraitStage(health);
  if (wince) return art.wince[stage]!;
  if (gaze !== 0 && stage <= GAZE_MAX_STAGE) return (gaze < 0 ? art.gazeLeft : art.gazeRight)[stage]!;
  return art.stages[stage]!;
}
