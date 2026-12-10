/**
 * Shared sprite palette: colours stored 0..255 (the renderer divides by 255 like textures:
 * no sRGB decode, see ruling R8f). Index 0 is transparent. At most 48 entries; the four enemy sets use 35, the items add 3, the decor adds none,
 * the first-person weapons add 1, the hero's HUD portrait adds 3.
 */
export const PALETTE: readonly [number, number, number][] = [
  [0, 0, 0], // 0 transparent
  [14, 16, 20], // 1 outline (darkest)
  [112, 122, 116], // 2 uniform light
  [78, 88, 84], // 3 uniform mid
  [50, 58, 58], // 4 uniform dark
  [26, 34, 32], // 5 helmet dark
  [44, 56, 52], // 6 helmet mid
  [100, 118, 108], // 7 helmet highlight (dull)
  [222, 164, 126], // 8 skin light (warm, ruddy)
  [184, 118, 88], // 9 skin mid
  [124, 70, 56], // 10 skin shadow
  [70, 42, 28], // 11 belt / leather
  [102, 68, 42], // 12 leather highlight
  [196, 176, 92], // 13 buckle brass
  [26, 26, 30], // 14 boots
  [64, 64, 74], // 15 boots highlight
  [40, 42, 50], // 16 gun metal dark
  [98, 104, 116], // 17 gun metal mid
  [178, 186, 198], // 18 gun metal light
  [66, 40, 24], // 19 wood dark
  [112, 70, 40], // 20 wood mid
  [255, 244, 170], // 21 muzzle flash core
  [255, 196, 72], // 22 muzzle flash mid
  [255, 128, 32], // 23 muzzle flash edge
  [20, 14, 16], // 24 eye / brow / mouth line
  [96, 44, 44], // 25 open mouth
  [92, 18, 18], // 26 dried blood
  [30, 36, 38], // 27 uniform deep (lines between overlapping body parts)
  [74, 38, 34], // 28 skin in the helmet's shadow
  [240, 236, 222], // 29 eye glint
  [150, 132, 92], // 30 camouflage smock light (soldier)
  [110, 96, 64], // 31 smock mid
  [72, 62, 42], // 32 smock dark
  [134, 138, 148], // 33 greatcoat light (boss; mid and dark reuse 17 and 15)
  [148, 40, 36], // 34 crimson (boss lapels and cap band)
  [200, 155, 45], // 35 brass (brass key; the accent of the brass door texture)
  [122, 88, 26], // 36 brass shadow
  [95, 105, 125], // 37 iron (iron key; the accent of the iron door texture)
  [44, 27, 19], // 38 leather in shadow (folds of the hero's jacket sleeve)
  [134, 86, 48], // 39 chestnut hair in the light (the hero's portrait; mid and dark reuse 20 and 19)
  [150, 104, 86], // 40 stubble (skin greyed by a day's beard)
  [104, 62, 84], // 41 bruise
];

/** Named palette indices (keep in sync with PALETTE above). */
export const C = {
  clear: 0,
  outline: 1,
  uniformLight: 2,
  uniform: 3,
  uniformDark: 4,
  helmetDark: 5,
  helmet: 6,
  helmetLight: 7,
  skinLight: 8,
  skin: 9,
  skinShadow: 10,
  belt: 11,
  beltLight: 12,
  buckle: 13,
  boots: 14,
  bootsLight: 15,
  metalDark: 16,
  metal: 17,
  metalLight: 18,
  woodDark: 19,
  wood: 20,
  flashCore: 21,
  flashMid: 22,
  flashEdge: 23,
  eye: 24,
  mouth: 25,
  blood: 26,
  uniformDeep: 27,
  skinDeep: 28,
  eyeWhite: 29,
  smockLight: 30,
  smock: 31,
  smockDark: 32,
  coatLight: 33,
  crimson: 34,
  brass: 35,
  brassDark: 36,
  iron: 37,
  leatherDark: 38,
  hairLight: 39,
  stubble: 40,
  bruise: 41,
} as const;

/** Muzzle flash colours; the renderer may draw these fullbright later. */
export const FLASH_INDICES: readonly number[] = [C.flashCore, C.flashMid, C.flashEdge];
