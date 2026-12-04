import { buildDollSet } from './guard';
import { C } from './palette';
import type { DollSpec, SpriteSet } from './paperdoll';

/**
 * A fictional machine gunner: camouflage smock and helmet cover in a dull tan, field-grey trousers, a pack with a
 * bedroll, ammunition belts round the neck and a long machine gun across the body. Heavier than the guard, and wider
 * by the gun, so the frame is 36 px. No insignia.
 */
export const SOLDIER_SPEC: DollSpec = {
  w: 36,
  h: 48,
  kit: 'soldier',
  colors: {
    skin: C.skin,
    uniform: C.smock,
    uniformLight: C.smockLight,
    uniformDark: C.smockDark,
    trousers: C.uniform,
    trousersLight: C.uniformLight,
    trousersDark: C.uniformDark,
    helmet: C.smockDark,
    helmetLight: C.smock,
    helmetDark: C.uniformDeep,
    pack: C.uniformDark,
    packLight: C.uniform,
    boots: C.boots,
    metal: C.metal,
    accent: C.buckle,
  },
};

/** 36x48 soldier frames, laid out like the guard's. */
export function buildSoldier(): SpriteSet {
  return buildDollSet(SOLDIER_SPEC);
}
