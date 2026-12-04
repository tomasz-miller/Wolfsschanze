import { C } from './palette';
import { Canvas } from './paperdoll';
import type { Sprite, SpriteSet } from './paperdoll';

/** The dog frame; it stands on row GROUND and the outline takes the row below. */
export const DOG_W = 32;
export const DOG_H = 24;
const GROUND = 22;

/**
 * Characters of the maps below: black saddle and mask (B, highlight b), tan coat (T, shadow t), cream chest and paws
 * (C), amber eye (E), pupil and nose (K), teeth (W), mouth (R), tongue (P).
 */
const KEY: Readonly<Record<string, number>> = {
  B: C.boots,
  b: C.bootsLight,
  T: C.wood,
  t: C.woodDark,
  C: C.smockLight,
  E: C.buckle,
  K: C.outline,
  W: C.eyeWhite,
  R: C.mouth,
  P: C.skinShadow,
};

type Pt = readonly [number, number];

function sprite(draw: (cv: Canvas) => void): Sprite {
  const cv = new Canvas(DOG_W, DOG_H);
  draw(cv);
  cv.outline(C.outline);
  return { w: cv.w, h: cv.h, px: cv.px };
}

/** A 2 px leg along `pts` ending in a paw whose toes point to `toe` (+1 = screen-right). */
function leg(cv: Canvas, pts: readonly Pt[], near: boolean, toe: 1 | -1 = 1): void {
  const col = near ? KEY.T! : KEY.t!;
  for (let i = 1; i < pts.length; i++) cv.limb(pts[i - 1]![0], pts[i - 1]![1], pts[i]![0], pts[i]![1], 2, col);
  const [x, y] = pts[pts.length - 1]!;
  cv.rect(toe === 1 ? x - 1 : x - 2, y, 3, 2, near ? KEY.C! : KEY.T!);
  cv.set(toe === 1 ? x - 1 : x, y, col);
}

// ---------------------------------------------------------------------------------------------
// Side view (facing screen-right)
// ---------------------------------------------------------------------------------------------

/** Head, neck, body and tail without the legs; the top row is row 1 of the frame. */
const SIDE_BODY: readonly string[] = [
  '......................B',
  '.....................BB.B',
  '.....................BtBBb',
  '....................BTTTTTb',
  '....................BBBETTBB',
  '...................TTTTTTBBBBK',
  '..................bTTTTTtRWRW',
  '........BBBBBBBBBBbTTTTTtBBB',
  '......BBBBBBBBBBBBBTTTTTt',
  '.....BBbBBBBBBBBBBTTTTCCt',
  '...BBTTTBBBBBBBTTTTTTCCC',
  '..BB..TTTTTTTTTTTTTTTCCt',
  '..BB..TTTTTTTTTTTTTTTTt',
  '.BB....tTTTttttttttTTT',
  '.Bb',
  '.b',
];

/** Leg poses: near hind, far hind, near front, far front. */
type Legs = readonly [readonly Pt[], readonly Pt[], readonly Pt[], readonly Pt[]];

const LEGS_STAND: Legs = [
  [[8, 14], [10, 17], [8, 19], [9, 21]],
  [[11, 14], [13, 17], [11, 19], [12, 21]],
  [[19, 14], [19, 21]],
  [[22, 13], [22, 21]],
];
/** Gallop, stretched: the hind paws push off, the forelegs reach. */
const LEGS_REACH: Legs = [
  [[8, 14], [6, 17], [3, 19], [3, 21]],
  [[10, 14], [8, 18], [6, 20]],
  [[19, 14], [23, 17], [27, 18]],
  [[21, 13], [25, 15], [28, 15]],
];
/** Gallop, gathered: all four paws under the belly. */
const LEGS_GATHER: Legs = [
  [[8, 14], [11, 17], [13, 19], [14, 21]],
  [[10, 14], [13, 18], [17, 20]],
  [[19, 14], [17, 18], [16, 21]],
  [[21, 13], [20, 18], [20, 21]],
];

/** Going down: the body has dropped and the legs fold under it. */
const LEGS_FOLD: Legs = [
  [[8, 19], [11, 21]],
  [[11, 19], [14, 20]],
  [[19, 19], [22, 21]],
  [[22, 18], [25, 20]],
];

/** `dy` lowers the body; the leg poses are given for a body one pixel left of where it is drawn. */
function side(legs: Legs, dy = 0): Sprite {
  const at = (pts: readonly Pt[]): Pt[] => pts.map(([x, y]) => [x + 1, y] as const);
  return sprite((cv) => {
    leg(cv, at(legs[1]), false);
    leg(cv, at(legs[3]), false);
    cv.map(1, 1 + dy, SIDE_BODY, KEY);
    cv.rect(7, 13 + dy, 5, 3, KEY.T!); // haunch
    cv.rect(7, 15 + dy, 4, 1, KEY.t!);
    leg(cv, at(legs[0]), true);
    leg(cv, at(legs[2]), true);
  });
}

// ---------------------------------------------------------------------------------------------
// Front and back views
// ---------------------------------------------------------------------------------------------

/** Head from the front, 12 px wide: pricked ears, slanting dark brows over amber eyes, black mask, fang tips. */
const HEAD_FRONT: readonly string[] = [
  'B..........B',
  'BB........BB',
  'BtB......BtB',
  'BtBB....BBtB',
  'BBBBBBBBBBBB',
  'BBBTTTTTTBBB',
  'TEEKTTTTKEET',
  '.TTTTBBTTTT.',
  '..TTBBBBTT..',
  '..tTBBBBTt..',
  '...TBKKBT...',
  '...tWBBWt...',
  '....tBBt....',
];

/** Snarl: ears laid back, lips drawn off the teeth. */
const HEAD_SNARL: readonly string[] = [
  'B..........B',
  'BB........BB',
  'BtB......BtB',
  'BtBB....BBtB',
  'BBBBBBBBBBBB',
  'BBBBTTTTBBBB',
  'TEEKBTTBKEET',
  '.TTTBBBBTTT.',
  '..TBBKKBBT..',
  '..TWBWWBWT..',
  '..tWRRRRWt..',
  '...WRPPRW...',
  '...tWWWWt...',
  '....tBBt....',
];

/** Yelp: eyes screwed shut, ears flat, mouth open. */
const HEAD_PAIN: readonly string[] = [
  '............',
  '............',
  'BBB......BBB',
  'BttBB..BBttB',
  '.BBBBBBBBBB.',
  'BBTTTTTTTTBB',
  'TKKKTTTTKKKT',
  '.TTTTBBTTTT.',
  '..TTBKKBTT..',
  '..tBRRRRBt..',
  '...BRPPRB...',
  '....tBBt....',
];

/**
 * Dog coming at the viewer, head carried low between the shoulders. `lift` raises the screen-left (+) or screen-right
 * (-) forepaw by that many rows; the head is shifted by (hx, hy); `crouch` lowers the body on shortened legs.
 */
function front(head: readonly string[], lift = 0, hx = 0, hy = 0, crouch = 0): Sprite {
  return sprite((cv) => {
    const top = crouch;
    cv.ellipse(16, 10.5 + top, 8, 4.5, KEY.B!); // shoulders and the saddle behind the head
    cv.rect(10, 7 + top, 3, 1, KEY.b!);
    cv.rect(19, 7 + top, 3, 1, KEY.b!);
    cv.rect(14, 17, 1, 4, KEY.t!); // hind legs, seen between the forelegs
    cv.rect(17, 17, 1, 4, KEY.t!);
    cv.rect(13, 21, 2, 2, KEY.t!);
    cv.rect(17, 21, 2, 2, KEY.t!);
    cv.rect(11, 12 + top, 10, 5, KEY.C!); // chest
    cv.rect(11, 16 + top, 10, 2, KEY.T!);
    cv.rect(13, 17 + top, 6, 1, KEY.t!);
    const liftL = Math.max(0, lift);
    const liftR = Math.max(0, -lift);
    const spread = crouch > 0 ? 1 : 0;
    const legTop = 12 + top;
    cv.rect(9 - spread, legTop, 3, GROUND - 1 - liftL - legTop, KEY.T!);
    cv.rect(9 - spread, legTop, 1, GROUND - 1 - liftL - legTop, KEY.t!);
    cv.rect(8 - spread, GROUND - 1 - liftL, 4, 2, KEY.C!);
    cv.rect(20 + spread, legTop, 3, GROUND - 1 - liftR - legTop, KEY.T!);
    cv.rect(22 + spread, legTop, 1, GROUND - 1 - liftR - legTop, KEY.t!);
    cv.rect(20 + spread, GROUND - 1 - liftR, 4, 2, KEY.C!);
    const h = new Canvas(DOG_W, DOG_H);
    h.map(10 + hx, 3 + hy + top, head, KEY);
    cv.stamp(h, KEY.K!);
  });
}

const BACK_BODY: readonly string[] = [
  '..B........B',
  '..BB......BB',
  '..BBB....BBB',
  '..BBBBBBBBBB',
  '..BBbBBBBbBB',
  '..BBBBBBBBBB',
  '.BBBBBBBBBBBB',
  '.BBbBBBBBBbBB',
  'BBBBBBBBBBBBBB',
  'BBBBBBBBBBBBBB',
  'TBBBBBBBBBBBBT',
  'TTBBBBBBBBBBTT',
  'TTTBBBBBBBBTTT',
  'TTTTtBBBBtTTTT',
  'TTTT.BBBB.TTTT',
  'TTT..BBBB..TTT',
  'TTT..bBBb..TTT',
  '.....BBBB',
  '......BB',
  '......BB',
];

function back(lift = 0): Sprite {
  return sprite((cv) => {
    cv.map(9, 1, BACK_BODY, KEY);
    const liftL = Math.max(0, lift);
    const liftR = Math.max(0, -lift);
    cv.rect(10, 18, 2, 3 - liftL, KEY.T!);
    cv.rect(9, GROUND - 1 - liftL, 3, 2, KEY.C!);
    cv.set(11, GROUND - 1 - liftL, KEY.T!);
    cv.rect(20, 18, 2, 3 - liftR, KEY.T!);
    cv.rect(20, GROUND - 1 - liftR, 3, 2, KEY.C!);
    cv.set(20, GROUND - 1 - liftR, KEY.T!);
  });
}

// ---------------------------------------------------------------------------------------------
// Bite and death
// ---------------------------------------------------------------------------------------------

/**
 * The lunge: head forward, separate fangs round a dark gape, forepaws reaching forward and down.
 * No muzzle flash (R15a-3).
 */
const BITE: readonly string[] = [
  '...........B........B',
  '...........BB......BB',
  '...........BtB....BtB',
  '...........BtBBBBBBtB',
  '...........BBBBTTBBBB',
  '...........TEEKBBKEET',
  '..........TTTBBBBBBTTT',
  '..........TBBBBKKBBBBT',
  '..........TBWBBBBBBWBT',
  '..........TBWKWKKWKWBT',
  '..........TBWKKKKKKWBT',
  '...........BKKRRRRKKB',
  '...........BKRRPPRRKB',
  '...........BWKRPPRKWB',
  '...........BWWKWWKWWB',
  '............BBBBBBBB',
  '.......TTT..tBBBBBBt..TTT',
  '......TTTT.CCCCCCCCCC.TTTT',
  '......TTTCCCCCCCCCCCCCCTTT',
  '......TTT.TTCCCCCCTT.TTT',
  '.....CCCC..TT.tt.TT..CCCC',
  '.....CWCW..CC.tt.CC..WCWC',
];

/** Lying on its side, head to screen-right, legs towards the viewer; the top row is row 14 of the frame. */
const LYING: readonly string[] = [
  '........BBBBBBBB',
  '.....BBBBBBBBBBBBBB.....B',
  '...BBBTTTTTTBBBBBBBTT..BB',
  '..BB.TTTTTTTTTTTTTTTTTTBTTT',
  '.BB..TTTTTTTTTTTTTTCCTTTTKTBB',
  '.B...tTTTTTTTTtTTTCCCtTTTTBBBK',
  '......tTTt...tTTt.....tTTBRB',
  '......TTT.....TTT.......tt',
  '......CC......CC',
];

function lying(pool: boolean): Sprite {
  return sprite((cv) => {
    if (pool) cv.ellipse(15, GROUND + 0.5, 13, 1.6, C.blood);
    cv.map(0, 14, LYING, KEY);
    if (pool) {
      cv.rect(25, 21, 3, 1, KEY.P!); // tongue out
      cv.rect(10, 18, 2, 2, C.blood);
    }
  });
}

/** 32x24 guard dog (a black-and-tan shepherd). It has no gun: `shoot` is [snarl, bite]. */
export function buildDog(): SpriteSet {
  return {
    views: {
      front: [front(HEAD_FRONT), front(HEAD_FRONT, 3, 0, 1), front(HEAD_FRONT, -3, 0, 1)],
      side: [side(LEGS_STAND), side(LEGS_REACH), side(LEGS_GATHER, 1)],
      back: [back(), back(2), back(-2)],
    },
    shoot: [front(HEAD_SNARL, 0, 0, 0, 2), sprite((cv) => cv.map(0, 1, BITE, KEY))],
    pain: front(HEAD_PAIN, 3, -3, 1),
    death: [front(HEAD_PAIN, 0, 2, 2, 4), side(LEGS_FOLD, 5), lying(false), lying(true)],
  };
}
