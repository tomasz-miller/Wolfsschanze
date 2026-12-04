import { BOSS_ARENA_LEVEL } from '../level/levels';
import type { LevelSource } from '../level/types';

/** Dev levels for a page URL query string (`location.search`): `level=boss` plays the boss arena alone (Task 16). */
export function devLevelsFromSearch(search: string): LevelSource[] | undefined {
  return new URLSearchParams(search).get('level') === 'boss' ? [BOSS_ARENA_LEVEL] : undefined;
}
