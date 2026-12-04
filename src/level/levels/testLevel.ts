import type { LevelSource } from '../types';

/** Development level: two rooms, a corridor with doors, a secret room, an exit, an alarm switch in the left room's west wall. */
export const TEST_LEVEL: LevelSource = {
  id: 'test',
  name: 'Test Level',
  grid: [
    '####################',
    '#......######......#',
    'A......D....D......E',
    '#......######......#',
    '###############P####',
    '##############...###',
    '##############...###',
    '####################',
  ],
  objects: [
    // Guards: lit left room facing S, right room patrolling a loop, dark lower area facing N (checks minSprite).
    { type: 'enemy', kind: 'guard', x: 5.5, y: 1.5, facing: 'S' },
    {
      type: 'enemy',
      kind: 'guard',
      x: 16.5,
      y: 1.5,
      facing: 'W',
      patrol: [
        { x: 17.5, y: 3.5 },
        { x: 14.5, y: 3.5 },
        { x: 14.5, y: 1.5 },
        { x: 17.5, y: 1.5 },
      ],
    },
    { type: 'enemy', kind: 'guard', x: 14.5, y: 6.5, facing: 'N' },
    // Left room.
    { type: 'light', x: 2.5, y: 1.5, color: 'warm', mode: 'steady' },
    { type: 'light', x: 5.5, y: 3.5, color: 'warm', mode: 'steady' },
    { type: 'light', x: 6.5, y: 1.5, color: 'red', mode: 'steady', alarmOnly: true },
    // Corridor.
    { type: 'light', x: 9.5, y: 2.5, color: 'warm', mode: 'flicker' },
    { type: 'light', x: 11.5, y: 2.5, color: 'red', mode: 'steady', alarmOnly: true },
    // Right room.
    { type: 'light', x: 14.5, y: 1.5, color: 'warm', mode: 'steady' },
    { type: 'light', x: 17.5, y: 3.5, color: 'warm', mode: 'steady' },
    { type: 'light', x: 13.5, y: 3.5, color: 'red', mode: 'steady', alarmOnly: true },
    // Secret room: a shot-out lamp.
    { type: 'light', x: 15.5, y: 5.5, color: 'warm', mode: 'broken' },
  ],
  player: { x: 3.5, y: 2.5, facing: 'E' },
};
