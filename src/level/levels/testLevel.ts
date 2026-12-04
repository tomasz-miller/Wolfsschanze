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
    // Every lamp hangs 0.12 off a wall face (LIGHT_NOT_ON_WALL).
    // Left room: north wall, south wall, and a red lamp on the south wall in the switch corner, 1.5 tiles from the
    // alarm switch, so the thrown lever is lit in alarm (a lamp on the switch's own wall only grazes it).
    { type: 'light', x: 2.5, y: 1.12, color: 'warm', mode: 'steady' },
    { type: 'light', x: 5.5, y: 3.88, color: 'warm', mode: 'steady' },
    { type: 'light', x: 1.5, y: 3.88, color: 'red', mode: 'steady', alarmOnly: true },
    // Corridor: warm on the north wall, red on the south wall.
    { type: 'light', x: 9.5, y: 2.12, color: 'warm', mode: 'flicker' },
    { type: 'light', x: 11.5, y: 2.88, color: 'red', mode: 'steady', alarmOnly: true },
    // Right room: north wall, south wall, and a red lamp on the west wall beside the door.
    { type: 'light', x: 14.5, y: 1.12, color: 'warm', mode: 'steady' },
    { type: 'light', x: 17.5, y: 3.88, color: 'warm', mode: 'steady' },
    { type: 'light', x: 13.12, y: 3.5, color: 'red', mode: 'steady', alarmOnly: true },
    // Secret room: a shot-out lamp on the east wall.
    { type: 'light', x: 16.88, y: 5.5, color: 'warm', mode: 'broken' },
  ],
  player: { x: 3.5, y: 2.5, facing: 'E' },
};
