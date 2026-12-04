import type { Facing } from './types';

/** Angle of each facing: 0 = east, y grows south, so N is -PI/2. */
export const FACING_ANGLE: Readonly<Record<Facing, number>> = { N: -Math.PI / 2, E: 0, S: Math.PI / 2, W: Math.PI };

/** Facing of a decor object whose level entry gives none (R15b2b-1). */
export const DEFAULT_DECOR_FACING: Facing = 'S';
