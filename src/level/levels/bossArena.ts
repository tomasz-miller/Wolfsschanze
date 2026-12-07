import type { LevelSource } from '../types';

/**
 * Development level for boss 1 (Task 16, `?level=boss`): a small start room with a medkit and ammo and an alarm switch
 * in its west wall, a door, then Ratzenhuber's 8x7 arena with two pillars for cover and the elevator in the wall behind
 * him. Every area has a red alarm-only lamp near it, so the alarm his fight raises never leaves it pitch black.
 * Not in the campaign.
 */
export const BOSS_ARENA_LEVEL: LevelSource = {
  id: 'bossArena',
  name: 'Boss Arena',
  grid: [
    '##############',
    '#####........#',
    '#####...#....#',
    '#...#........#',
    'A...D........E',
    '#...#........#',
    '#####...#....#',
    '#####........#',
    '##############',
  ],
  objects: [
    // He faces the door, the elevator (13,4) behind him.
    { type: 'boss', id: 'ratzenhuber', x: 11.5, y: 4.5, facing: 'W', arena: { x0: 5, y0: 1, x1: 12, y1: 7 } },
    // Every lamp hangs 0.12 off a wall face (LIGHT_NOT_ON_WALL).
    { type: 'light', x: 2.5, y: 3.12, color: 'warm', mode: 'steady' },
    { type: 'light', x: 6.5, y: 1.12, color: 'warm', mode: 'steady' },
    { type: 'light', x: 10.5, y: 1.12, color: 'warm', mode: 'steady' },
    { type: 'light', x: 6.5, y: 7.88, color: 'warm', mode: 'flicker' },
    { type: 'light', x: 10.5, y: 7.88, color: 'warm', mode: 'steady' },
    { type: 'light', x: 12.88, y: 2.5, color: 'red', mode: 'steady', alarmOnly: true },
    { type: 'light', x: 5.12, y: 6.5, color: 'red', mode: 'steady', alarmOnly: true },
    { type: 'light', x: 8.5, y: 1.12, color: 'red', mode: 'steady', alarmOnly: true },
    { type: 'light', x: 8.5, y: 7.88, color: 'red', mode: 'steady', alarmOnly: true },
    // Start room: a red lamp on the south wall, near the alarm switch (0,4) in the west wall (a lamp on the switch's
    // own wall would only graze it).
    { type: 'light', x: 2.5, y: 5.88, color: 'red', mode: 'steady', alarmOnly: true },
    // Start room, off the centre row.
    { type: 'pickup', kind: 'medkit', x: 1.5, y: 3.5 },
    { type: 'pickup', kind: 'ammo', x: 1.5, y: 5.5 },
  ],
  player: { x: 1.5, y: 4.5, facing: 'E' },
};
