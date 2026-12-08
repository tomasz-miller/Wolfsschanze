import type { LevelSource } from '../types';
import { LEVEL_1 } from './level1';

export { TEST_LEVEL } from './testLevel';
export { BOSS_ARENA_LEVEL } from './bossArena';
export { LEVEL_1 };

/** Campaign levels in play order: level 1, Gatehouse. TEST_LEVEL and BOSS_ARENA_LEVEL are dev levels, not in it. */
export const CAMPAIGN: LevelSource[] = [LEVEL_1];
