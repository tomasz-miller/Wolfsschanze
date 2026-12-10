import type { LevelSource } from '../types';

/**
 * Development level: two rooms, a corridor with doors, a secret room, an exit, an alarm switch in the left room's west
 * wall, one pickup of each kind and decor of each kind.
 */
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
    // One pickup of each kind (R15b1-4), off the centre row so a straight walk east does not collect them by
    // accident. Left room: medkit, ration and ammo along the south wall, the brass key in the north-east corner.
    { type: 'pickup', kind: 'medkit', x: 2.5, y: 3.5 },
    { type: 'pickup', kind: 'ration', x: 3.5, y: 3.5 },
    { type: 'pickup', kind: 'ammo', x: 4.5, y: 3.5 },
    { type: 'pickup', kind: 'brassKey', x: 6.5, y: 1.5 },
    // Right room: the light machine gun by the door, the iron key near the elevator. No door needs the keys yet.
    { type: 'pickup', kind: 'lmg', x: 13.5, y: 1.5 },
    { type: 'pickup', kind: 'ironKey', x: 18.5, y: 3.5 },
    // Secret room (dark): the heavy machine gun as the reward.
    // Beside the pushwall's path ((15,4) slides to (15,6)), so the block never passes over it.
    { type: 'pickup', kind: 'hmg', x: 16.5, y: 5.5 },
    // Decor (R15b2-4), all solid, all off the routes: the centre row y = 2, the doors, the alarm runner's way to the
    // switch at (0,2), the right-room patrol loop and the pushwall path (15,4)-(15,6).
    // Left room, along the north wall: a barrel in the corner, a table under the lamp, a locker beside it. Table and
    // locker face S, into the room. The locker's back stands 0.01 off the north wall (y = 1 + depth / 2 + 0.01); the
    // table stands free of it.
    { type: 'decor', sprite: 'barrel', x: 1.4, y: 1.4, solid: true },
    { type: 'decor', sprite: 'table', x: 2.5, y: 1.5, solid: true, facing: 'S' },
    { type: 'decor', sprite: 'locker', x: 3.5, y: 1.14125, solid: true, facing: 'S' },
    // Left room: a bunk in the south-east corner, beside the south lamp, its long side along the south wall, facing N
    // into the room, its back 0.01 off the wall (y = 4 - depth / 2 - 0.01).
    { type: 'decor', sprite: 'bunk', x: 6.5, y: 3.765, solid: true, facing: 'N' },
    // Right room: a second barrel in the dim north-east corner, the only tile outside the patrol loop.
    { type: 'decor', sprite: 'barrel', x: 18.5, y: 1.5, solid: true },
  ],
  player: { x: 3.5, y: 2.5, facing: 'E' },
};
