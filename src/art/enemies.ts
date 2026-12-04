import { buildDog } from './dog';
import { buildGuard } from './guard';
import type { SpriteSet } from './paperdoll';
import { buildRatzenhuber } from './ratzenhuber';
import { buildSoldier } from './soldier';

/** One sprite set per enemy kind; `boss` is Ratzenhuber. */
export interface EnemyArt {
  guard: SpriteSet;
  soldier: SpriteSet;
  dog: SpriteSet;
  boss: SpriteSet;
}

export function buildEnemyArt(): EnemyArt {
  return { guard: buildGuard(), soldier: buildSoldier(), dog: buildDog(), boss: buildRatzenhuber() };
}
