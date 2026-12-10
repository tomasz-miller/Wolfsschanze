import { C } from './palette';
import type { Sprite } from './paperdoll';

/**
 * The HUD portrait of Roman Mielnik "Dąb": a head close-up seen from the front, filling the frame from the hair to
 * the chin. Bare-headed, chestnut hair cut short with a side part, low straight brows right over the eyes, a square
 * jaw with a day's stubble; the roll-neck sweater and the collar of the dark work jacket show only in the last rows.
 * No insignia. Lit from the upper left, so his left side (our right) is in shadow.
 *
 * Five damage stages by health, a wince for each (eyes shut, teeth bared) and a dead frame, all drawn from one pixel
 * map plus small patches, on the shared palette. Every stage also has the head turned a little to each side
 * (`turn`); the HUD shows those as glances while he is unhurt or nearly so (stages 0 to GAZE_MAX_STAGE).
 */
export const PORTRAIT_W = 22;
export const PORTRAIT_H = 23;
export const PORTRAIT_STAGES = 5;
/** The last damage stage that still glances about (health 100-60); a hurt man looks at what is in front of him. */
export const GAZE_MAX_STAGE = 1;

/** Where he looks: -1 screen-left (his right), 0 ahead at the player, 1 screen-right. */
export type Gaze = -1 | 0 | 1;

/**
 * Where the features are in the frames looking ahead: the top row of the eyes, how many rows high they are and the
 * columns of each (his right eye, on screen-left, first), the row of the mouth, and the rows of the head (the neck
 * and clothes below never turn). In a turned frame every feature is one pixel to that side.
 */
export const PORTRAIT_FEATURES = {
  eyeY: 9,
  eyeRows: 2,
  eyes: [[6, 8], [13, 15]],
  mouthY: 15,
  headRows: 19,
} as const;

export interface PortraitArt {
  /** One frame per damage stage: 0 clean .. 4 heavily bloodied. */
  stages: Sprite[];
  /** The same stages, wincing. */
  wince: Sprite[];
  dead: Sprite;
  /** Every stage with the head turned to screen-left and to screen-right. */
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
  '......dddddddddd......',
  '....ddhhhHHHhhhhdd....',
  '...dhhhHHHHhhhhhhhd...',
  '...dhhHHHhhhhhdhhhd...',
  '...dhHHhhhhhhsdhhhd...',
  '...dhhhhhhsSSSsdhhd...',
  '...dhhhsSSSSSSSsxhd...',
  '...dsSSSSSSSSSSsxxd...',
  '...dsdddddSSdddddxd...',
  '...ssxgegxSSxgegxxx...',
  '...ssxgegxSxxgegxxX...',
  '...sSSSSSSSxSSSSsxX...',
  '....ssSSSsSSxSSsxx....',
  '....xssSxSSSSXSsxX....',
  '....xtsSSSxxSSstxX....',
  '....xtssXXXXXXstxX....',
  '....xttSsSSSSsstxX....',
  '.....xttsSSSSsttX.....',
  '......xtttssttxX......',
  '......oXxxssxxXo......',
  '...jjjKkkkkkkkkKjjj...',
  '.jjjjJjKkkkkkkKjJjjjj.',
  'jjjjjjJjKkkkkKjJjjjjjj',
];

/** A run of pixels: the keys of `run` from (x, y) rightwards. */
type Span = readonly [x: number, y: number, run: string];

/** A patch: a change of expression (`face`), then marks on top of it (`px`). */
interface Patch {
  face?: readonly Span[];
  px?: readonly Span[];
}

/** Wounds add up: each stage keeps the ones before it. None touches the outermost column of the face. */
const WOUNDS: readonly Patch[] = [
  {},
  // 79-60: a scratch across his right cheek.
  { px: [[5, 11, 'b'], [6, 12, 'B'], [7, 13, 'B']] },
  // 59-40: a cut over his left brow, and a bruise under that eye.
  { px: [[14, 6, 'B'], [14, 7, 'B'], [15, 7, 'b'], [13, 11, 'ppp'], [15, 12, 'p']] },
  // 39-20: the cut runs down the face, the eye swells shut, the nose bleeds.
  { px: [[12, 9, 'peeep'], [12, 10, 'ppppp'], [16, 11, 'B'], [15, 12, 'B'], [15, 13, 'b'], [10, 14, 'B'], [10, 15, 'b']] },
  // 19-1: blood from the hairline down the other side and over the chin, teeth gritted.
  {
    face: [[8, 15, 'ewwwwe']],
    px: [
      [8, 5, 'b'], [8, 6, 'B'], [7, 7, 'B'], [6, 8, 'B'], [5, 9, 'B'], [5, 10, 'B'], [5, 11, 'b'], [6, 11, 'b'],
      [11, 16, 'B'], [11, 17, 'B'], [10, 18, 'b'], [14, 14, 'B'], [14, 15, 'b'],
    ],
  },
];

/**
 * Pain: the brows pinched down towards the nose with a furrow between them, the eyes screwed shut into short creases,
 * the teeth bared in a narrow mouth whose corners are pulled down. Applied over a stage, under its blood.
 */
const WINCE: Patch = {
  face: [
    [10, 7, 'xx'], [5, 8, 'sddddXXdddds'],
    [5, 9, 'sxxdd'], [12, 9, 'ddxxs'], [5, 10, 'xXeex'], [12, 10, 'xeeXx'], [6, 11, 'xXx'], [13, 11, 'xXx'],
    [8, 15, 'ewwwwe'], [7, 16, 'esXXXXse'],
  ],
};

/** Lids closed in sunken sockets, the jaw hanging open; the skin is drained by DRAIN below. */
const DEAD: Patch = {
  face: [[5, 9, 'xsssx'], [12, 9, 'xsssx'], [5, 10, 'XeeeX'], [12, 10, 'XeeeX'], [8, 15, 'XMMMMX'], [9, 16, 'MMMM']],
};

/** The colour of the dead: every skin tone one step down. */
const DRAIN: Readonly<Record<string, string>> = { S: 's', s: 'x', x: 'X', t: 'x' };

/** The ears, rows and columns in the frame looking ahead: his right ear on screen-left, his left on screen-right. */
const EAR_ROWS = [9, 10, 11] as const;
const EAR_X = [3, PORTRAIT_W - 4] as const;

function put(rows: string[], spans: readonly Span[] | undefined): void {
  for (const [x, y, run] of spans ?? []) rows[y] = rows[y]!.slice(0, x) + run + rows[y]!.slice(x + run.length);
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

/** The rows of a stage looking ahead: the base, an optional expression, then every wound up to that stage on top. */
function stageRows(stage: number, expression?: Patch): string[] {
  const rows = [...BASE];
  // Wound expressions first (the gritted teeth of the last stage), then the expression, then the blood over both.
  for (let i = 0; i <= stage; i++) put(rows, WOUNDS[i]!.face);
  if (expression) put(rows, expression.face);
  for (let i = 0; i <= stage; i++) put(rows, WOUNDS[i]!.px);
  return rows;
}

/**
 * The head turned a little to one side (-1 screen-left, 1 screen-right), from finished rows looking ahead, so
 * wounds stay on their features. In every head row the outline stays and all inside it moves one pixel that way:
 * the cheek on the side he turns to loses its outer column and the other one gains one. The ear on the side he
 * turns to goes behind the cheek (the outline is a pixel narrower there), the other ear shows one pixel wider,
 * inwards, so the outline never grows. Both irises go to that side of their eyes and widen to two pixels, so a
 * glance shows a dark, alert eye with one pixel of white behind it. The neck and clothes stay.
 */
function turn(ahead: readonly string[], side: -1 | 1): string[] {
  const rows = ahead.map((row, y) => {
    if (y >= PORTRAIT_FEATURES.headRows) return row;
    const a = row.search(/[^.]/);
    const b = row.length - 1 - [...row].reverse().join('').search(/[^.]/);
    if (b - a < 3) return row;
    const inside = row.slice(a + 1, b);
    const moved = side < 0 ? inside.slice(1) + inside[inside.length - 1]! : inside[0]! + inside.slice(0, -1);
    return row.slice(0, a + 1) + moved + row.slice(b);
  });
  // `hidden` is the ear on the side he turns to, `shown` the other one, which widens towards the face.
  const [hidden, shown] = side < 0 ? EAR_X : [EAR_X[1], EAR_X[0]];
  for (const y of EAR_ROWS) {
    const ear = rows[y]![shown]!;
    put(rows, [[hidden, y, '.'], [shown + side, y, ear]]);
  }
  const { eyeY, eyeRows } = PORTRAIT_FEATURES;
  for (let y = eyeY; y < eyeY + eyeRows; y++) rows[y] = rows[y]!.replaceAll('geg', side < 0 ? 'eeg' : 'gee');
  return rows;
}

export function buildPortrait(): PortraitArt {
  const stages: Sprite[] = [];
  const wince: Sprite[] = [];
  const gazeLeft: Sprite[] = [];
  const gazeRight: Sprite[] = [];
  for (let s = 0; s < PORTRAIT_STAGES; s++) {
    const rows = stageRows(s);
    stages.push(sprite(rows));
    wince.push(sprite(stageRows(s, WINCE)));
    gazeLeft.push(sprite(turn(rows, -1)));
    gazeRight.push(sprite(turn(rows, 1)));
  }
  const dead = stageRows(PORTRAIT_STAGES - 1, DEAD).map((row, y) =>
    // The head only: the collar and jacket keep their colours.
    y >= PORTRAIT_FEATURES.headRows ? row : row.replace(/[Ssxt]/g, (k) => DRAIN[k] ?? k),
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
