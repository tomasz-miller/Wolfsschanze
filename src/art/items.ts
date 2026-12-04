import type { PickupKind } from '../level/types';
import { C } from './palette';
import { Canvas } from './paperdoll';
import type { Sprite } from './paperdoll';

/**
 * Pickup sprites (R15b1): one frame per PickupKind, drawn from pixel maps on the shared palette at the pixel density
 * of the enemies (48 px per 0.9 wall heights), so a medkit is a small tin and a machine gun is as long as a guard is
 * tall. Every map is outlined, which takes one pixel on each side of the frame; the bottom outline row rests on the
 * floor. No item uses FLASH_INDICES.
 */
export type ItemArt = Record<PickupKind, Sprite>;

/** Frame size [w, h] of each item in sprite pixels. */
export const ITEM_SIZE: Readonly<Record<PickupKind, readonly [number, number]>> = {
  medkit: [16, 13],
  ration: [17, 11],
  ammo: [15, 12],
  lmg: [40, 12],
  hmg: [46, 14],
  brassKey: [9, 16],
  ironKey: [9, 16],
};

/**
 * Medkit: a cream enamelled tin with a leather carrying strap, a steel clasp and one crimson drop on the front.
 * The mark is a long-necked drop, not a cross (content rule: no real insignia): at one screen pixel per texel a
 * symmetric diamond reads as a plus, so the drop is narrow for three rows and widest low down.
 */
const MEDKIT: readonly string[] = [
  '....lllll.....',
  '...l.....l....',
  'WWWWWWWWWWWWWW',
  'WWWWWWWWWWWWWW',
  'ssssssMMssssss',
  'WWWWWWRWWWWWWW',
  'WWWWWWRRWWWWWs',
  'WWWWWWRRWWWWWs',
  'WWWWWRRRRWWWWs',
  'WWWWWRRRRWWWWs',
  'ssssssRRssssss',
];
const MEDKIT_KEY: Readonly<Record<string, number>> = {
  W: C.eyeWhite,
  s: C.coatLight,
  R: C.crimson,
  M: C.metal,
  l: C.beltLight,
};

/** Ration: a dark loaf with two slashes leaning on a tin can with a paper label. Warm browns, low and round. */
const RATION: readonly string[] = [
  '.MMMM..........',
  'MmmmmM...BBBB..',
  'MMMMMM.BBBbBBB.',
  'TTTTTTBBbBBBbBB',
  'TTttTTBBBBbBBBB',
  'TTTTTTBBBBBBBbB',
  'TTTTTTBBBBBBBBB',
  'mmmmmmbBBBBBBBb',
  'mmmmmmbbbbbbbbb',
];
const RATION_KEY: Readonly<Record<string, number>> = {
  M: C.metalLight,
  m: C.metal,
  T: C.smockLight,
  t: C.woodDark,
  B: C.wood,
  b: C.woodDark,
};

/** Ammo: an open grey-green steel box, a row of brass cartridges standing in it, a dark stripe on the front. */
const AMMO: readonly string[] = [
  '.Y.Y.Y.Y.Y.Y.',
  '.Y.Y.Y.Y.Y.Y.',
  '.y.y.y.y.y.y.',
  'LLLLLLLLLLLLL',
  'GGGGGGGGGGGGG',
  'GGGGGGGGGGGGg',
  'GGdddddddddGg',
  'GGGGGGGGGGGGg',
  'GGGGGGGGGGGGg',
  'ggggggggggggg',
];
const AMMO_KEY: Readonly<Record<string, number>> = {
  Y: C.brass,
  y: C.brassDark,
  L: C.uniformLight,
  G: C.uniform,
  g: C.uniformDark,
  d: C.helmetDark,
};

const GUN_KEY: Readonly<Record<string, number>> = {
  S: C.wood,
  s: C.woodDark,
  L: C.metalLight,
  M: C.metal,
  m: C.metalDark,
  G: C.uniform,
  g: C.uniformDark,
  Y: C.brass,
};

/**
 * Light machine gun on its side, muzzle to screen-right: wooden stock, a lit top edge along receiver and pierced
 * barrel jacket, pistol grip, a straight magazine under the receiver.
 */
const LMG: readonly string[] = [
  '..................................L...',
  'SSSSS...LLLLLLLLLLLLLLLLLLLLLLLLLLLL..',
  'SSSSSSSMMMMMMMMMMMMMMmMmMmMmMmMmMMMMLL',
  'sSSSSSSMMMMMMMMMMMMMMMMMMMMMMMMMMMM...',
  '.sSSSSSmmMMmmmmmmmm...................',
  '..sssss.MMm..mmmm.....................',
  '........MMm..mMMm.....................',
  '........Mmm..mMMm.....................',
  '.............mMMm.....................',
  '.............mmmm.....................',
];

/**
 * Heavy machine gun: longer and deeper than the light one, a thick ribbed barrel, an open bipod at the muzzle, and a
 * grey-green belt drum with a brass feed under the receiver.
 */
const HMG: readonly string[] = [
  '.......................................L....',
  'SSSSS....LLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLL...',
  'SSSSSSSMMMMMMMMMMMMMMMMmMMmMMmMMmMMmMMmMMM..',
  'SSSSSSSMMMMMMMMMMMMMMMMmMMmMMmMMmMMmMMmMMLLL',
  'sSSSSSSMMMMMMMMMMMMMMMMmMMmMMmMMmMMmMMmMMM..',
  '.sSSSSSmmmMYYGGGGGGmmmmmmmmmmmmmmmmmMMmm....',
  '..sssss.MMm.GGGGGGGG...............MM.MM....',
  '........MMm.GGgGGgGG..............MM...MM...',
  '........Mmm.GGgGGgGG.............MM.....MM..',
  '............GGGGGGGG............MM.......MM.',
  '............gggggggg...........LL.........LL',
  '.............gggggg............LL.........LL',
];

/** Upright key, bow on top, two wards at the foot; `K` is the metal, `k` its shadow, `H` the lit edge. */
const KEY_SHAPE: readonly string[] = [
  '.HKKKK.',
  'HKkkkKK',
  'HK...KK',
  'HK...KK',
  'HKkkkKK',
  '.KKKKK.',
  '..HKk..',
  '..HKk..',
  '..HKk..',
  '..HKk..',
  '..HKKKK',
  '..HKk..',
  '..HKKKK',
  '..HKKK.',
];

function item(kind: PickupKind, rows: readonly string[], key: Readonly<Record<string, number>>): Sprite {
  const [w, h] = ITEM_SIZE[kind];
  const cv = new Canvas(w, h);
  cv.map(1, 1, rows, key);
  cv.outline(C.outline);
  return { w: cv.w, h: cv.h, px: cv.px };
}

/** One sprite per pickup kind. An enemy's ammo drop is drawn with the `ammo` sprite. */
export function buildItems(): ItemArt {
  return {
    medkit: item('medkit', MEDKIT, MEDKIT_KEY),
    ration: item('ration', RATION, RATION_KEY),
    ammo: item('ammo', AMMO, AMMO_KEY),
    lmg: item('lmg', LMG, GUN_KEY),
    hmg: item('hmg', HMG, GUN_KEY),
    brassKey: item('brassKey', KEY_SHAPE, { K: C.brass, k: C.brassDark, H: C.buckle }),
    ironKey: item('ironKey', KEY_SHAPE, { K: C.iron, k: C.metalDark, H: C.metalLight }),
  };
}
