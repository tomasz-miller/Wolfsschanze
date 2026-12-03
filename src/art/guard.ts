import { C } from './palette';
import { drawDoll } from './paperdoll';
import type { DollSpec, Pose, SpriteSet } from './paperdoll';

export type { Sprite, SpriteSet } from './paperdoll';

/** A fictional 1940s bunker guard: field-grey uniform, steel helmet, brown leather, black boots. No insignia. */
export const GUARD_SPEC: DollSpec = {
  w: 32,
  h: 48,
  colors: {
    skin: C.skin,
    uniform: C.uniform,
    uniformDark: C.uniformDark,
    helmet: C.helmet,
    boots: C.boots,
    metal: C.metal,
    accent: C.buckle,
  },
};

/**
 * 32x48 guard frames. Side frames face screen-right (the renderer mirrors them for the other side).
 * Shoot, pain and death frames are drawn from the front; death ignores the view.
 */
export function buildGuard(): SpriteSet {
  const stand = (view: 'front' | 'side' | 'back', legPhase: number): ReturnType<typeof drawDoll> =>
    drawDoll(GUARD_SPEC, { legPhase, arms: 'ready' }, view);
  const views = {
    front: [stand('front', 0), stand('front', 1), stand('front', -1)],
    side: [stand('side', 0), stand('side', 1), stand('side', -1)],
    back: [stand('back', 0), stand('back', 1), stand('back', -1)],
  };
  const pose = (arms: Pose['arms']): Pose => ({ legPhase: 0, arms });
  return {
    views,
    shoot: [drawDoll(GUARD_SPEC, pose('aim'), 'front'), drawDoll(GUARD_SPEC, pose('fire'), 'front')],
    pain: drawDoll(GUARD_SPEC, pose('pain'), 'front'),
    death: ([0, 1, 2, 3] as const).map((deathStage) =>
      drawDoll(GUARD_SPEC, { legPhase: 0, arms: 'ready', deathStage }, 'front'),
    ),
  };
}
