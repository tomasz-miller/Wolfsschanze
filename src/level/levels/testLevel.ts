import type { LevelSource } from '../types';

/** Development level: two rooms, a corridor with doors, a secret room, an exit. */
export const TEST_LEVEL: LevelSource = {
  id: 'test',
  name: 'Test Level',
  grid: [
    '####################',
    '#......#####.......#',
    '#......D....D......E',
    '#......#####.......#',
    '###############P####',
    '##############...###',
    '##############...###',
    '####################',
  ],
  objects: [],
  player: { x: 3.5, y: 2.5, facing: 'E' },
};
