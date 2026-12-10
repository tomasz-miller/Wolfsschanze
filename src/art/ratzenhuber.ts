import { C } from './palette';
import { Canvas, muzzleFlash } from './paperdoll';
import type { Sprite, SpriteSet } from './paperdoll';

/**
 * Ratzenhuber, the bunker commandant: a satirical caricature of a pompous staff officer. A fat man in a grey
 * greatcoat with crimson lapels, an oversized peaked cap, a monocle, a pencil moustache, black gloves and a pistol.
 * The cap badge is fictional: an upright key (bow on top, bit at the bottom right) in a ring, all brass. No real insignia.
 */
export const BOSS_W = 40;
export const BOSS_H = 56;
/** He stands on this row; the outline takes the row below. */
const GROUND = 54;

/**
 * Characters of the maps; the cap and the coat share the grey ramp.
 * G/H/d/D coat mid, light, dark, deep; R/r crimson and its shade; K/k black leather and its shine; Y brass;
 * S/L/s/e skin mid, light, shadow, deep; B brow and pupil; W eye white; M monocle rim; N flushed nose; O open mouth;
 * m/n/o gun metal mid, light, dark.
 */
const KEY: Readonly<Record<string, number>> = {
  G: C.metal,
  H: C.coatLight,
  d: C.bootsLight,
  D: C.metalDark,
  R: C.crimson,
  r: C.blood,
  K: C.boots,
  k: C.bootsLight,
  Y: C.buckle,
  S: C.skin,
  L: C.skinLight,
  s: C.skinShadow,
  e: C.skinDeep,
  B: C.eye,
  W: C.eyeWhite,
  M: C.metalLight,
  N: C.skinShadow,
  O: C.mouth,
  m: C.metal,
  n: C.metalLight,
  o: C.metalDark,
};
const K = (ch: string): number => KEY[ch]!;

function sprite(draw: (cv: Canvas) => void, after?: (cv: Canvas) => void): Sprite {
  const cv = new Canvas(BOSS_W, BOSS_H);
  draw(cv);
  cv.rect(0, GROUND + 1, BOSS_W, BOSS_H, 0);
  cv.outline(C.outline);
  after?.(cv);
  return { w: cv.w, h: cv.h, px: cv.px };
}

// ---------------------------------------------------------------------------------------------
// Cap and head
// ---------------------------------------------------------------------------------------------

/** Peaked cap from the front, 22 px wide: a flared crown with the badge, the crimson band, the black visor. */
const CAP_FRONT: readonly string[] = [
  '........GGGGGG',
  '.....GGGGGGGGGGGG',
  '...GGHHGGYYYYGGGGGd',
  '.GGHHGGGYDYYDYGGGGGGd',
  'GGHHGGGYDDYYDDYGGGGGdd',
  'GGHGGGGYDDYDDDYGGGGGdd',
  'GGGGGGGYDDYYDDYGGGGddd',
  '.GGGGGGGYDYDDYGGGGGdd',
  '..GGGGGGGYYYYGGGGGdd',
  '...RRRRRRRRRRRRRRRr',
  '...rRRRRRRRRRRRRRrr',
  '..KKkkkKKKKKKKKKKKKK',
  '...KKKKKKKKKKKKKKKK',
];

const CAP_BACK: readonly string[] = [
  '........GGGGGG',
  '.....GGGGGGGGGGGG',
  '...GGHHGGGGGGGGGGGd',
  '.GGHHGGGGGGGGGGGGGGGd',
  'GGHHGGGGGGGGGGGGGGGGdd',
  'GGHGGGGGGGGGGGGGGGGGdd',
  'GGGGGGGGGGGGGGGGGGGddd',
  '.GGGGGGGGGGGGGGGGGGdd',
  '..GGGGGGGGGGGGGGGGdd',
  '...RRRRRRRRRRRRRRRr',
  '...rRRRRRRRRRRRRRrr',
];

/** Cap from the side, facing screen-right: the crown pushed up at the front, the visor jutting out. */
const CAP_SIDE: readonly string[] = [
  '.........GGGGGG',
  '......GGGGGGGGGGG',
  '....GGGGHHGGGGGGGG',
  '..GGGGGHHGGGGGGYYG',
  '.GGGGGGGGGGGGGGYYGG',
  'dGGGGGGGGGGGGGGGGGG',
  'ddGGGGGGGGGGGGGGGGd',
  '.ddGGGGGGGGGGGGGGd',
  '..dddGGGGGGGGGGGd',
  '...rRRRRRRRRRRRR',
  '...rrRRRRRRRRRRR',
  '...........KKKKkKK',
  '............KKKKKKK',
];

/**
 * Face from the front, 16 px wide: small eyes far apart under the visor's shadow, a monocle on his left eye with its
 * cord, a bulbous flushed nose, a pencil moustache, a small tight mouth, jowls and a double chin.
 */
const FACE_FRONT: readonly string[] = [
  '.eeeeeeeeeeeeee',
  '.eBBBBeeeeMMMMe',
  'sSSWBSLLLLMWBMSs',
  'LSSssSLNNLMssMSL',
  'LLSSSLNNNNLMMYLL',
  'LLLSSSNNNNSSSYLL',
  'LLsSBBBSSBBBSsYL',
  'sLLsSSSSSSSSsLLs',
  'sLLLsBBBBBBsLLLs',
  'sSLLBsSSSSsBLLSs',
  '.sSLLLssssLLLSs',
  '..sSSLLLLLLSSs',
  '....ssSSSSss',
];

/** Hit: the brows knit, the eyes screw shut, the monocle drops on its cord, the mouth opens in a groan. */
const FACE_PAIN: readonly string[] = [
  '.eeeBBeeeeBBeee',
  '.eBBeeeeeeeeBBe',
  'sSBBBSLLLLSBBBSs',
  'LSSSSSLNNLSSSSSL',
  'LLSSSLNNNNLSSYLL',
  'LLLSSSNNNNSSSYLL',
  'LLsSBBBSSBBBSsYL',
  'sLLsSSOOOOSSsLYs',
  'sLLLSSOOOOSSMMMs',
  'sSLLLsSSSSsLMWMs',
  '.sSLLLssssLLMMM',
  '..sSSLLLLLLSSs',
  '....ssSSSSss',
];

/** Bald head from the front, for when the cap is gone: rows that replace the brow band. */
const SCALP_FRONT: readonly string[] = ['....LLLLLLLL', '..LLLLLLLLLLLS', '.LLLLLLLLLLLLSs', '.SLLLLLLLLLLSSs'];

/** Profile facing screen-right: the monocle glints at the eye, the nose and the belly of the chin lead. */
const FACE_SIDE: readonly string[] = [
  '..ddSSSSSSSee',
  '.dddSSSSSSeBBB',
  'dddSSSSSSLLWBM',
  'ddSSLsSSLLLLLMLL',
  'sSSSLsSSLLLLLLLN',
  'sSSSSSSSLLLBBBB',
  'ssSSSSSLLLLLOO',
  'sssSSSLLLLLLLLs',
  '.LLLSSSLLLLLLs',
  'LLLLLsSSLLLLs',
  '.sLLssSSSSSs',
  '..ss..sssss',
];

/** Back of the head under the cap: cropped grey hair, ears, and two rolls of neck over the collar. */
const HEAD_BACK: readonly string[] = [
  '..dddddddddddd',
  '.SddddddddddddS',
  'LSSdddddddddSSSs',
  'LSSSSSSSSSSSSSSs',
  '.sLLLLLLLLLLLSs',
  '.LLLLLLLLLLLLLS',
  '.ssssssssssssss',
  '..LLLLLLLLLLLS',
  '..sSSSSSSSSSss',
];

function headFront(cv: Canvas, dx: number, dy: number, face: readonly string[], cap: readonly [number, number] | null): void {
  const h = new Canvas(BOSS_W, BOSS_H);
  h.rect(11 + dx, 16 + dy, 1, 3, K('S')); // ears
  h.rect(28 + dx, 16 + dy, 1, 3, K('s'));
  h.map(12 + dx, 13 + dy, face, KEY);
  if (cap) h.map(9 + dx + cap[0], 1 + dy + cap[1], CAP_FRONT, KEY);
  else h.map(12 + dx, 10 + dy, SCALP_FRONT, KEY);
  cv.stamp(h, K('D'));
}

// ---------------------------------------------------------------------------------------------
// Body, front and back
// ---------------------------------------------------------------------------------------------

/** Half-width of the greatcoat on row y: square shoulders, the belly at the belt, a flared skirt. */
function coatHalf(y: number): number {
  if (y < 38) return Math.round(12 + ((y - 24) * 2) / 14);
  return Math.round(14 + (y - 38) / 10);
}

/** The coat without arms, from row 24 to the hem on row 48. */
function coatBody(cv: Canvas): void {
  for (let y = 24; y <= 48; y++) {
    const hw = coatHalf(y);
    cv.rect(20 - hw, y, 2 * hw, 1, K('G'));
    cv.rect(20 - hw, y, 2, 1, K('H'));
    cv.rect(20 + hw - 4, y, 4, 1, K('d'));
  }
  cv.rect(5, 48, 30, 1, K('D')); // hem
  cv.rect(8, 24, 24, 1, K('H')); // light along the shoulders
}

function boots(cv: Canvas, liftL: number, liftR: number): void {
  const boot = (x: number, lift: number): void => {
    cv.rect(x, 49, 7, GROUND - 48 - lift, K('K'));
    cv.rect(x, 49, 2, GROUND - 49 - lift, K('k'));
    cv.rect(x, GROUND - lift - 1, 7, 1, K('k'));
  };
  boot(12, liftL);
  boot(21, liftR);
}

/** Pistol hanging muzzle-down (a hit arm). */
const PISTOL_DOWN: readonly string[] = ['.oooo', '.mmo.o', '.mmoo', '.mmo', '.nmo', '.nmo', '.mmo', '..oo'];

/**
 * Pistol at the low ready under a gloved fist whose top left corner is (hx, hy), angled down and out to `dir`
 * (-1 = screen-left), with a light row along the top of the slide.
 */
function pistolLow(cv: Canvas, hx: number, hy: number, dir: 1 | -1): void {
  const x0 = dir === -1 ? hx - 1 : hx + 4;
  cv.limb(x0, hy + 4, x0 + 4 * dir, hy + 7, 3, K('m'));
  cv.line(x0, hy + 2, x0 + 5 * dir, hy + 6, K('n'));
  cv.rect(dir === -1 ? x0 - 6 : x0 + 5, hy + 7, 2, 2, K('o')); // muzzle
  cv.set(x0 + dir, hy + 7, K('o')); // trigger guard
  cv.rect(hx, hy, 4, 4, K('K'));
  cv.rect(hx, hy, 4, 1, K('k'));
}

type FrontArms = 'ready' | 'aim' | 'pain' | 'hang';

function frontBody(cv: Canvas, arms: FrontArms): void {
  coatBody(cv);
  cv.rect(13, 24, 14, 3, K('d')); // turned-up collar behind the jowls
  for (let i = 0; i <= 6; i++) {
    cv.rect(13 + i, 26 + i, 7 - i, 1, K('R')); // crimson lapels
    cv.rect(20, 26 + i, 7 - i, 1, K('R'));
    cv.set(13 + i, 26 + i, K('r'));
    cv.set(26 - i, 26 + i, K('r'));
  }
  cv.rect(19, 26, 2, 5, K('D')); // collar and tie
  cv.rect(21, 33, 1, 15, K('D')); // double-breasted front
  for (const y of [34, 37, 44]) {
    cv.set(16, y, K('Y'));
    cv.set(25, y, K('Y'));
  }
  cv.rect(6, 40, 28, 2, K('K')); // belt over the belly
  cv.rect(6, 40, 28, 1, K('k'));
  cv.rect(18, 39, 4, 4, K('Y'));
  cv.rect(19, 40, 2, 2, K('D'));
  cv.rect(8, 44, 5, 1, K('d')); // pocket flaps
  cv.rect(27, 44, 5, 1, K('D'));
  cv.rect(8, 24, 5, 2, K('Y')); // shoulder boards
  cv.rect(27, 24, 5, 2, K('Y'));
  cv.rect(9, 25, 3, 1, K('R'));
  cv.rect(28, 25, 3, 1, K('R'));

  const a = new Canvas(BOSS_W, BOSS_H);
  const akimbo = (): void => {
    a.limb(31, 28, 36, 33, 5, K('G')); // fist on the hip, elbow out
    a.line(33, 27, 38, 32, K('d'));
    a.limb(35, 35, 32, 38, 4, K('d'));
    a.rect(29, 37, 4, 4, K('K'));
    a.rect(29, 37, 4, 1, K('k'));
  };
  if (arms === 'ready') {
    akimbo();
    a.limb(9, 28, 7, 33, 5, K('G')); // low ready: forearm forward at the belt, pistol angled down
    a.line(7, 27, 5, 32, K('H'));
    pistolLow(a, 7, 34, -1);
  } else if (arms === 'aim') {
    akimbo();
    a.ellipse(10.5, 31, 4.5, 4.5, K('H')); // foreshortened sleeve, pistol straight at the viewer
    a.rect(7, 33, 8, 2, K('G'));
    a.map(7, 23, ['...o', '..nmo', '..nKo', '..nKo', '..mmo', '.kkkkk', 'KKKKKK', 'KkKkKK', '.KKKK'], KEY);
    a.set(8, 28, K('o'));
  } else if (arms === 'pain') {
    a.limb(31, 28, 34, 34, 5, K('G')); // the free hand clutches the chest, the pistol arm drops low
    a.rect(35, 29, 1, 6, K('d'));
    a.limb(33, 36, 26, 33, 4, K('d'));
    a.rect(22, 31, 4, 4, K('K'));
    a.rect(22, 31, 4, 1, K('k'));
    a.limb(9, 28, 5, 35, 5, K('G')); // knocked down beside the belly
    a.rect(2, 30, 1, 6, K('H'));
    a.rect(3, 38, 4, 4, K('K'));
    a.rect(3, 38, 4, 1, K('k'));
    a.map(2, 42, PISTOL_DOWN, KEY);
  } else {
    a.limb(31, 28, 34, 38, 5, K('G')); // arms hanging
    a.rect(35, 30, 1, 9, K('d'));
    a.rect(32, 41, 4, 4, K('K'));
    a.limb(9, 28, 6, 38, 5, K('G'));
    a.rect(3, 30, 1, 9, K('H'));
    a.rect(4, 41, 4, 4, K('K'));
  }
  cv.stamp(a, K('D'));
}

function front(arms: FrontArms, liftL = 0, liftR = 0, sway = 0, pain = false): Sprite {
  return sprite((cv) => {
    boots(cv, liftL, liftR);
    const u = new Canvas(BOSS_W, BOSS_H);
    frontBody(u, arms);
    headFront(u, pain ? 1 : 0, pain ? 2 : 0, pain ? FACE_PAIN : FACE_FRONT, pain ? [3, -2] : [0, 0]);
    cv.blit(u, () => sway);
  });
}

function back(liftL = 0, liftR = 0, sway = 0): Sprite {
  return sprite((cv) => {
    boots(cv, liftL, liftR);
    const u = new Canvas(BOSS_W, BOSS_H);
    // low ready in front of the body: only the muzzle shows past his right elbow (screen-right)
    pistolLow(u, 29, 34, 1);
    coatBody(u);
    u.rect(13, 23, 14, 3, K('d')); // collar
    u.rect(13, 25, 14, 1, K('D'));
    u.rect(20, 27, 1, 12, K('d')); // back seam
    u.rect(20, 41, 1, 8, K('D')); // vent
    u.rect(13, 38, 14, 2, K('d')); // half-belt with two buttons
    u.rect(13, 38, 14, 1, K('H'));
    u.set(14, 39, K('Y'));
    u.set(25, 39, K('Y'));
    u.rect(8, 24, 5, 2, K('Y')); // shoulder boards
    u.rect(27, 24, 5, 2, K('Y'));
    const a = new Canvas(BOSS_W, BOSS_H);
    a.limb(9, 28, 4, 33, 5, K('G')); // fist on the hip (screen-left), elbow out
    a.line(7, 27, 2, 32, K('H'));
    a.limb(5, 35, 8, 38, 4, K('G'));
    a.rect(7, 37, 4, 4, K('K'));
    a.limb(31, 28, 34, 34, 5, K('G')); // pistol arm: the elbow, the forearm is in front of the body
    a.line(33, 27, 36, 33, K('d'));
    a.rect(32, 35, 5, 2, K('d'));
    u.stamp(a, K('D'));
    const h = new Canvas(BOSS_W, BOSS_H);
    h.map(12, 12, HEAD_BACK, KEY);
    h.map(9, 1, CAP_BACK, KEY);
    u.stamp(h, K('D'));
    cv.blit(u, () => sway);
  });
}

// ---------------------------------------------------------------------------------------------
// Side view (facing screen-right)
// ---------------------------------------------------------------------------------------------

/** Front edge of the coat in profile: the belly leads. */
function bellyX(y: number): number {
  if (y <= 38) return Math.round(24 + ((y - 24) * 7) / 14);
  return Math.round(31 - ((y - 38) * 4) / 10);
}

function side(phase: number): Sprite {
  return sprite((cv) => {
    // boots: one forward, one back when walking
    const boot = (x: number, lift: number, near: boolean): void => {
      cv.rect(x, 49, 7, GROUND - 48 - lift, near ? K('K') : C.outline);
      cv.rect(x + 5, GROUND - lift - 2, 4, 3, near ? K('K') : C.outline); // toe
      cv.rect(x, 49, 7, 1, K('k'));
      if (near) cv.rect(x + 6, GROUND - lift - 2, 3, 1, K('k'));
    };
    const step = Math.round(4 * phase);
    boot(15 - step, phase < 0 ? 2 : 0, false);
    boot(15 + step, phase > 0 ? 2 : 0, true);
    for (let y = 24; y <= 48; y++) {
      const x1 = bellyX(y);
      const x0 = y < 40 ? 11 : 10;
      cv.rect(x0, y, x1 - x0 + 1, 1, K('G'));
      cv.rect(x0, y, 3, 1, K('d'));
      cv.rect(x1 - 1, y, 2, 1, K('H'));
    }
    cv.rect(10, 48, 18, 1, K('D')); // hem
    cv.rect(12, 23, 12, 3, K('d')); // collar
    cv.rect(20, 25, 5, 6, K('R')); // lapel
    cv.rect(20, 25, 1, 6, K('r'));
    cv.rect(11, 40, 21, 2, K('K')); // belt
    cv.rect(11, 40, 21, 1, K('k'));
    cv.rect(29, 39, 3, 4, K('Y'));
    for (const y of [34, 37, 44]) cv.set(bellyX(y) - 2, y, K('Y'));
    cv.rect(14, 24, 6, 2, K('Y')); // shoulder board
    cv.rect(15, 25, 4, 1, K('R'));
    const h = new Canvas(BOSS_W, BOSS_H);
    h.map(12, 12, FACE_SIDE, KEY);
    h.map(10, 1, CAP_SIDE, KEY);
    cv.stamp(h, K('D'));
    const a = new Canvas(BOSS_W, BOSS_H);
    a.limb(17, 28, 16, 35, 5, K('G')); // pistol arm: forearm raised, pistol in front of the chest
    a.rect(14, 27, 1, 8, K('d'));
    a.limb(17, 36, 26, 32, 4, K('H'));
    a.rect(25, 30, 1, 4, K('D'));
    a.map(27, 28, ['......o', 'mnmmmmm', 'mmmmmmo', 'oooo', '..o.o', '..oo'], KEY);
    a.rect(26, 30, 4, 4, K('K'));
    a.rect(26, 30, 4, 1, K('k'));
    cv.stamp(a, K('D'));
  });
}

// ---------------------------------------------------------------------------------------------
// Death
// ---------------------------------------------------------------------------------------------

/** The cap on its own, knocked off: `x`, `y` is its top left corner. */
function looseCap(cv: Canvas, x: number, y: number): void {
  const c = new Canvas(BOSS_W, BOSS_H);
  c.map(x, y, CAP_FRONT.slice(4), KEY);
  cv.stamp(c, K('D'));
}

function deathStagger(): Sprite {
  return sprite((cv) => {
    boots(cv, 2, 0);
    const u = new Canvas(BOSS_W, BOSS_H);
    frontBody(u, 'pain');
    headFront(u, 1, 2, FACE_PAIN, null);
    cv.blit(u, (y) => Math.round(Math.max(0, 48 - y) / 12));
    looseCap(cv, 3, 2);
  });
}

function deathKnees(): Sprite {
  return sprite((cv) => {
    const u = new Canvas(BOSS_W, BOSS_H);
    frontBody(u, 'hang');
    headFront(u, -1, 3, FACE_PAIN, null);
    u.rect(17, 36, 4, 3, C.blood);
    u.rect(18, 39, 2, 3, C.blood);
    cv.blit(u, (y) => -Math.round(Math.max(0, 44 - y) / 10), 9); // sunk onto the knees, sagging to one side
    cv.rect(3, 52, 34, 3, K('d')); // the coat pooling on the floor
    cv.rect(3, 52, 34, 1, K('G'));
    looseCap(cv, 17, 44);
  });
}

function deathFall(): Sprite {
  return sprite((cv) => {
    cv.rect(26, 46, 8, 8, K('d')); // coat skirt and legs stretched out
    cv.rect(26, 46, 8, 2, K('G'));
    cv.rect(32, 44, 6, 11, K('K')); // boot soles towards the viewer
    cv.rect(32, 44, 6, 1, K('k'));
    cv.rect(34, 47, 2, 6, K('k'));
    cv.limb(24, 46, 15, 37, 15, K('G')); // torso going over backwards
    cv.limb(27, 40, 20, 33, 3, K('H'));
    cv.limb(14, 44, 24, 52, 4, K('d'));
    cv.limb(19, 47, 27, 39, 2, K('K')); // belt
    cv.rect(22, 42, 3, 3, K('Y'));
    cv.rect(18, 38, 3, 3, C.blood);
    cv.limb(12, 38, 5, 46, 4, K('G')); // arm thrown back
    cv.rect(2, 46, 4, 4, K('K'));
    cv.limb(24, 36, 20, 41, 4, K('H')); // the other folded over the belly
    cv.rect(17, 41, 4, 4, K('K'));
    cv.ellipse(12, 30, 6, 6, K('L')); // bald head tipped back
    cv.ellipse(13.5, 31.5, 4, 4, K('S'));
    cv.rect(8, 27, 5, 1, K('H'));
    cv.rect(13, 30, 3, 1, K('B')); // eye shut
    cv.rect(15, 32, 3, 2, K('N')); // nose
    cv.rect(13, 34, 4, 1, K('B')); // moustache
    cv.rect(13, 35, 3, 2, K('O')); // mouth open
    cv.rect(8, 35, 5, 2, K('s')); // roll of the neck
    looseCap(cv, 1, 13);
  });
}

function deathLying(): Sprite {
  return sprite((cv) => {
    cv.ellipse(21, GROUND + 0.5, 17, 1.8, C.blood); // blood pool
    cv.rect(13, 50, 22, 5, K('d')); // coat spread on the floor
    cv.rect(31, 48, 4, 4, K('G')); // knees
    cv.rect(34, 44, 5, 11, K('K')); // boots, toes up
    cv.rect(34, 44, 5, 1, K('k'));
    cv.rect(35, 46, 1, 8, K('k'));
    cv.ellipse(24, 47.5, 10, 9, K('G')); // the belly
    cv.ellipse(23, 45, 7, 5, K('G'));
    cv.limb(18, 40, 27, 39, 2, K('H'));
    cv.rect(15, 51, 18, 4, K('d'));
    cv.rect(25, 38, 2, 16, K('K')); // belt over it
    cv.rect(25, 38, 2, 2, K('Y'));
    cv.set(20, 39, K('Y')); // buttons
    cv.set(22, 38, K('Y'));
    cv.rect(18, 41, 3, 2, C.blood);
    cv.rect(13, 44, 4, 8, K('R')); // lapel
    cv.ellipse(9.5, 48.5, 4.5, 4.5, K('L')); // bald head, face up
    cv.rect(6, 51, 8, 3, K('S'));
    cv.rect(6, 53, 8, 2, K('s'));
    cv.rect(9, 43, 2, 2, K('N')); // nose
    cv.rect(11, 45, 1, 3, K('B')); // moustache
    cv.set(8, 45, K('B')); // eye shut
    cv.rect(12, 48, 1, 2, K('O'));
    cv.limb(18, 51, 22, 53, 3, K('H')); // arm on the floor
    cv.rect(22, 52, 4, 3, K('K'));
    cv.rect(27, 53, 5, 2, K('o')); // pistol
    cv.set(27, 53, K('n'));
    const c = new Canvas(BOSS_W, BOSS_H);
    c.map(1, 50, ['.GGGG', 'GGHGGG', 'RRRRRR', 'KKKKKKK'], KEY); // the cap, come to rest by his head
    cv.stamp(c, K('D'));
    cv.rect(0, 0, BOSS_W, BOSS_H / 2, 0);
  });
}

/** 40x56 boss frames, laid out like the guard's: shoot is [aim, fire], death ends lying on the floor. */
export function buildRatzenhuber(): SpriteSet {
  const flash = [C.flashCore, C.flashMid, C.flashEdge] as const;
  const aim = (fire: boolean): Sprite =>
    sprite(
      (cv) => {
        boots(cv, 0, 0);
        frontBody(cv, 'aim');
        headFront(cv, -1, 1, FACE_FRONT, [0, 0]);
      },
      fire ? (cv) => muzzleFlash(cv, flash, 10.5, 26, 1.5) : undefined,
    );
  return {
    views: {
      front: [front('ready'), front('ready', 2, 0, -1), front('ready', 0, 2, 1)],
      side: [side(0), side(1), side(-1)],
      back: [back(), back(2, 0, -1), back(0, 2, 1)],
    },
    shoot: [aim(false), aim(true)],
    pain: front('pain', 0, 0, 0, true),
    death: [deathStagger(), deathKnees(), deathFall(), deathLying()],
  };
}
