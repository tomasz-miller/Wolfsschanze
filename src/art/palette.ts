/**
 * Shared sprite palette: colours stored 0..255 (the renderer divides by 255 like textures:
 * no sRGB decode, see ruling R8f). Index 0 is transparent. At most 48 entries; the guard uses about 26.
 */
export const PALETTE: readonly [number, number, number][] = [
  [0, 0, 0], // 0 transparent
  [16, 17, 20], // 1 outline (darkest)
  [122, 128, 116], // 2 uniform light
  [92, 98, 88], // 3 uniform mid
  [62, 68, 64], // 4 uniform dark
  [38, 46, 42], // 5 helmet dark
  [58, 68, 62], // 6 helmet mid
  [94, 108, 98], // 7 helmet highlight (dull)
  [212, 188, 166], // 8 skin light (pale, neutral)
  [170, 144, 124], // 9 skin mid
  [98, 78, 70], // 10 skin shadow
  [74, 46, 30], // 11 belt / leather
  [102, 68, 42], // 12 leather highlight
  [196, 176, 92], // 13 buckle brass
  [26, 26, 30], // 14 boots
  [60, 60, 68], // 15 boots highlight
  [46, 48, 54], // 16 gun metal dark
  [96, 100, 108], // 17 gun metal mid
  [156, 160, 168], // 18 gun metal light
  [66, 40, 24], // 19 wood dark
  [108, 68, 40], // 20 wood mid
  [255, 244, 170], // 21 muzzle flash core
  [255, 196, 72], // 22 muzzle flash mid
  [255, 128, 32], // 23 muzzle flash edge
  [28, 22, 24], // 24 eye
  [96, 44, 44], // 25 mouth / open mouth
  [92, 18, 18], // 26 dried blood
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
} as const;

/** Muzzle flash colours; the renderer may draw these fullbright later. */
export const FLASH_INDICES: readonly number[] = [C.flashCore, C.flashMid, C.flashEdge];
