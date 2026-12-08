import type { LevelSource } from '../types';

/**
 * Level 1, "Gatehouse": the guard post at the outer gate. Dąb comes in through the coal cellar (south-west), knifes a
 * sentry, fights through the guard room, takes the brass key from the barracks, crosses the store (dogs) to the brass
 * door, picks up the light machine gun in the armoury, clears the gate hall and the sentry post, and meets Ratzenhuber
 * in the arena before the lift (north-east).
 *
 * Rooms (floor rectangles, x0-x1 / y0-y1):
 *   start cellar 1-4 / 24-27        knife corridor 6-13 / 25-26     secret 1 8-10 / 22-23
 *   guard room 15-21 / 22-27        hub corridor 3-22 / 19-20       barracks 3-10 / 12-17
 *   store 16-22 / 12-17             secret 2 13-14 / 14-16          lobby 24-25 / 14-16
 *   armoury 27-30 / 15-19           gate hall 24-35 / 21-27         sentry post 33-34 / 16-19
 *   antechamber 31-35 / 12-14       arena 27-36 / 2-10
 * Wall textures: W (wood) rings the barracks and the guard room, S (steel) the armoury and the arena, the rest is
 * concrete; both secret walls sit in plain concrete.
 */
export const LEVEL_1: LevelSource = {
  id: 'level1',
  name: 'Gatehouse',
  grid: [
    //00000000001111111111222222222233333333
    //01234567890123456789012345678901234567
    '######################################', // 0
    '##########################SSSSSESSSSSS', // 1
    '##########################S..........S', // 2
    '##########################S..........S', // 3
    '##########################S..S....S..S', // 4
    '##########################S..........S', // 5
    '##########################S....SS....S', // 6
    '##########################S..........S', // 7
    '##########################S..S....S..S', // 8
    '##########################S..........S', // 9
    '##########################S..........S', // 10
    '##WWWWWWWWWW##############SSSSSSSDSSSS', // 11
    '##W........W####.......########.....##', // 12
    '##W........W####.......########.....##', // 13
    '##W........W#..#.......#..SSSSS.....##', // 14
    '##W........W#..P..........S....S#D####', // 15
    '##W........W#..#.......#..B....S#..###', // 16
    '##W........W####.......###S....S#..###', // 17
    '##WWWWWDWWWW##A####D######S....S#..###', // 18
    '###....................###S....S#..###', // 19
    '###....................###SSDSSS#D####', // 20
    '##############WWWWDWWWW#............##', // 21
    '########...###W.......W#............##', // 22
    '########...###W.......W#............##', // 23
    '#....####P####W.......W#...#...#....##', // 24
    '#....D........D.......W#............##', // 25
    '#....#........W.......W#............##', // 26
    '#....#########W.......W#............##', // 27
    '##############WWWWWWWWW###############', // 28
  ],
  objects: [
    // ---- Enemies. Alert partners are paired at load: nearest unpartnered enemy within PARTNER_DIST = 2 (fsm.ts
    // assignPartners), so each pair stands at most 1.42 apart and every other enemy is more than 2 from it.

    // (1) Knife lesson: a lone guard at the guard-room door (14,25), his back to the 8-tile corridor. Before any fight.
    { type: 'enemy', kind: 'guard', x: 12.5, y: 25.5, facing: 'E' },

    // (2) Pair 1, guard room, the first fight: one watches the west door, one stands at the table.
    { type: 'enemy', kind: 'guard', x: 17.5, y: 24.5, facing: 'W' },
    { type: 'enemy', kind: 'guard', x: 18.5, y: 25.5, facing: 'S' },

    // (3) Pair 2, barracks: a guard side-on to the door (faces W, the table) and a soldier at his locker, back to the
    // door (faces N). Neither sees the door; the east side of the room is behind both.
    { type: 'enemy', kind: 'guard', x: 7.5, y: 14.5, facing: 'W' },
    { type: 'enemy', kind: 'soldier', x: 6.5, y: 13.5, facing: 'N' },

    // (4) Pair 3, store: two dogs. One watches the hub door, one sniffs at the secret wall (15,15), its back to the
    // room.
    { type: 'enemy', kind: 'dog', x: 19.5, y: 14.5, facing: 'S' },
    { type: 'enemy', kind: 'dog', x: 18.5, y: 15.5, facing: 'W' },

    // (5) Pair 4, gate hall: a soldier facing the armoury door and one walking the hall round both pillars (clockwise
    // on the map, so the player sees his back on two of the four legs).
    { type: 'enemy', kind: 'soldier', x: 32.5, y: 25.5, facing: 'W' },
    {
      type: 'enemy',
      kind: 'soldier',
      x: 32.5,
      y: 26.5,
      facing: 'W',
      patrol: [
        { x: 25.5, y: 26.5 },
        { x: 25.5, y: 22.5 },
        { x: 34.5, y: 22.5 },
        { x: 34.5, y: 26.5 },
      ],
    },

    // (6) A lone guard at the antechamber door (33,15), facing the way the player comes.
    { type: 'enemy', kind: 'guard', x: 34.5, y: 16.5, facing: 'S' },

    // (7) Ratzenhuber in front of the lift (31,1). The arena is the whole room; the two-tile block (31-32,6) hides him
    // from the door (33,11).
    { type: 'boss', id: 'ratzenhuber', x: 31.5, y: 3.5, facing: 'S', arena: { x0: 27, y0: 2, x1: 36, y1: 10 } },

    // ---- Warm lamps: 36 (33 steady, 2 flicker, 1 broken), each 0.12 off a fixed wall face. Every floor tile outside
    // the secrets is within 4 tiles of a working one with a clear line to it (levels.test.ts).
    // Start cellar.
    { type: 'light', x: 2.5, y: 24.12, color: 'warm', mode: 'steady' }, // north wall
    // Knife corridor.
    { type: 'light', x: 6.5, y: 25.12, color: 'warm', mode: 'steady' }, // west end, north wall
    { type: 'light', x: 10.5, y: 25.12, color: 'warm', mode: 'steady' }, // north wall, beside the secret wall (9,24)
    // Guard room.
    { type: 'light', x: 16.5, y: 22.12, color: 'warm', mode: 'steady' }, // north wall, west of the door (18,21)
    { type: 'light', x: 21.5, y: 22.12, color: 'warm', mode: 'steady' }, // north wall, east end
    { type: 'light', x: 18.5, y: 27.88, color: 'warm', mode: 'steady' }, // south wall, over the table
    // Hub corridor.
    { type: 'light', x: 3.12, y: 19.5, color: 'warm', mode: 'steady' }, // west end wall
    { type: 'light', x: 10.5, y: 19.12, color: 'warm', mode: 'flicker' }, // north wall, by barracks door and switch
    { type: 'light', x: 17.5, y: 19.12, color: 'warm', mode: 'steady' }, // north wall, east half
    { type: 'light', x: 22.88, y: 20.5, color: 'warm', mode: 'steady' }, // east end wall
    // Barracks.
    { type: 'light', x: 7.5, y: 12.12, color: 'warm', mode: 'steady' }, // north wall
    { type: 'light', x: 3.12, y: 14.5, color: 'warm', mode: 'steady' }, // west wall, between the bunks
    { type: 'light', x: 9.5, y: 17.88, color: 'warm', mode: 'steady' }, // south wall, east of the door (7,18)
    // Store: the north-east lamp is broken; the room is lit from the west, south and east walls.
    { type: 'light', x: 20.5, y: 12.12, color: 'warm', mode: 'broken' }, // north wall
    { type: 'light', x: 16.12, y: 14.5, color: 'warm', mode: 'steady' }, // west wall, beside the secret wall (15,15)
    { type: 'light', x: 21.5, y: 17.88, color: 'warm', mode: 'steady' }, // south wall, east of the hub door (19,18)
    { type: 'light', x: 22.88, y: 13.5, color: 'warm', mode: 'steady' }, // east wall, over the barrels
    // Lobby: shines through the opening (23,15) along row 15 onto the secret wall (15,15).
    { type: 'light', x: 25.88, y: 15.5, color: 'warm', mode: 'steady' }, // east wall
    // Armoury.
    { type: 'light', x: 30.88, y: 16.5, color: 'warm', mode: 'steady' }, // east wall, over the machine gun
    { type: 'light', x: 27.12, y: 19.5, color: 'warm', mode: 'steady' }, // west wall, south end
    // Gate hall.
    { type: 'light', x: 30.5, y: 21.12, color: 'warm', mode: 'steady' }, // north wall, between the doors
    { type: 'light', x: 29.5, y: 27.88, color: 'warm', mode: 'steady' }, // south wall
    { type: 'light', x: 26.88, y: 24.5, color: 'warm', mode: 'steady' }, // west pillar (27,24), west face
    { type: 'light', x: 35.88, y: 22.5, color: 'warm', mode: 'steady' }, // east wall, north end
    { type: 'light', x: 34.5, y: 27.88, color: 'warm', mode: 'steady' }, // south wall, east end
    // Sentry post.
    { type: 'light', x: 34.88, y: 18.5, color: 'warm', mode: 'flicker' }, // east wall
    // Antechamber.
    { type: 'light', x: 35.88, y: 13.5, color: 'warm', mode: 'steady' }, // east wall, facing the red lamp
    { type: 'light', x: 31.5, y: 14.88, color: 'warm', mode: 'steady' }, // south wall, west end
    // Arena: one in each corner, one on each side wall, one by the door, one on the centre pillar's north face.
    { type: 'light', x: 27.12, y: 2.5, color: 'warm', mode: 'steady' }, // west wall, north corner
    { type: 'light', x: 36.88, y: 2.5, color: 'warm', mode: 'steady' }, // east wall, north corner
    { type: 'light', x: 27.12, y: 6.5, color: 'warm', mode: 'steady' }, // west wall
    { type: 'light', x: 36.88, y: 6.5, color: 'warm', mode: 'steady' }, // east wall
    { type: 'light', x: 32.5, y: 5.88, color: 'warm', mode: 'steady' }, // centre pillar (32,6), north face
    { type: 'light', x: 27.12, y: 10.5, color: 'warm', mode: 'steady' }, // west wall, south corner
    { type: 'light', x: 36.88, y: 10.5, color: 'warm', mode: 'steady' }, // east wall, south corner
    { type: 'light', x: 32.5, y: 10.88, color: 'warm', mode: 'steady' }, // south wall, by the door (33,11)

    // ---- Red alarm-only lamps: one or more in every area, the secrets included.
    { type: 'light', x: 4.88, y: 26.5, color: 'red', mode: 'steady', alarmOnly: true }, // start cellar
    { type: 'light', x: 7.5, y: 26.88, color: 'red', mode: 'steady', alarmOnly: true }, // knife corridor
    { type: 'light', x: 8.12, y: 23.5, color: 'red', mode: 'steady', alarmOnly: true }, // secret 1
    { type: 'light', x: 15.12, y: 23.5, color: 'red', mode: 'steady', alarmOnly: true }, // guard room
    { type: 'light', x: 19.5, y: 22.12, color: 'red', mode: 'steady', alarmOnly: true }, // guard room, north door
    { type: 'light', x: 4.5, y: 20.88, color: 'red', mode: 'steady', alarmOnly: true }, // hub west
    { type: 'light', x: 14.5, y: 20.88, color: 'red', mode: 'steady', alarmOnly: true }, // hub, opposite the switch
    { type: 'light', x: 21.5, y: 19.12, color: 'red', mode: 'steady', alarmOnly: true }, // hub east
    { type: 'light', x: 10.88, y: 15.5, color: 'red', mode: 'steady', alarmOnly: true }, // barracks
    { type: 'light', x: 16.12, y: 13.5, color: 'red', mode: 'steady', alarmOnly: true }, // store
    { type: 'light', x: 13.5, y: 16.88, color: 'red', mode: 'steady', alarmOnly: true }, // secret 2
    { type: 'light', x: 24.5, y: 14.12, color: 'red', mode: 'steady', alarmOnly: true }, // lobby
    { type: 'light', x: 27.12, y: 18.5, color: 'red', mode: 'steady', alarmOnly: true }, // armoury
    { type: 'light', x: 24.12, y: 24.5, color: 'red', mode: 'steady', alarmOnly: true }, // gate hall west
    { type: 'light', x: 35.88, y: 24.5, color: 'red', mode: 'steady', alarmOnly: true }, // gate hall east
    { type: 'light', x: 33.12, y: 17.5, color: 'red', mode: 'steady', alarmOnly: true }, // sentry post
    { type: 'light', x: 31.12, y: 13.5, color: 'red', mode: 'steady', alarmOnly: true }, // antechamber
    { type: 'light', x: 29.5, y: 2.12, color: 'red', mode: 'steady', alarmOnly: true }, // arena, four corners' walls
    { type: 'light', x: 34.5, y: 2.12, color: 'red', mode: 'steady', alarmOnly: true },
    { type: 'light', x: 29.5, y: 10.88, color: 'red', mode: 'steady', alarmOnly: true },
    { type: 'light', x: 35.5, y: 10.88, color: 'red', mode: 'steady', alarmOnly: true },

    // ---- Pickups.
    // Secret 1 (pushwall (9,24) slides north to (9,22); both pickups beside its path).
    { type: 'pickup', kind: 'medkit', x: 8.5, y: 22.5 },
    { type: 'pickup', kind: 'ammo', x: 10.5, y: 22.5 },
    // Guard room.
    { type: 'pickup', kind: 'ammo', x: 20.5, y: 26.5 },
    { type: 'pickup', kind: 'ration', x: 16.5, y: 27.5 },
    // Barracks: the brass key in the far north-west corner, past both enemies.
    { type: 'pickup', kind: 'brassKey', x: 4.5, y: 12.5 },
    { type: 'pickup', kind: 'ration', x: 9.5, y: 12.5 },
    { type: 'pickup', kind: 'ammo', x: 4.5, y: 16.5 },
    // Store.
    { type: 'pickup', kind: 'ammo', x: 21.5, y: 17.5 },
    { type: 'pickup', kind: 'ration', x: 16.5, y: 16.5 },
    // Secret 2 (pushwall (15,15) slides west to (13,15)).
    { type: 'pickup', kind: 'medkit', x: 14.5, y: 14.5 },
    { type: 'pickup', kind: 'ammo', x: 14.5, y: 16.5 },
    // Armoury: the light machine gun (+10 rounds) and two boxes.
    { type: 'pickup', kind: 'lmg', x: 29.5, y: 17.5 },
    { type: 'pickup', kind: 'ammo', x: 30.5, y: 15.5 },
    { type: 'pickup', kind: 'ammo', x: 30.5, y: 19.5 },
    // Gate hall.
    { type: 'pickup', kind: 'ammo', x: 24.5, y: 27.5 },
    { type: 'pickup', kind: 'medkit', x: 35.5, y: 21.5 },
    // Antechamber: the last stop before the boss.
    { type: 'pickup', kind: 'medkit', x: 31.5, y: 12.5 },
    { type: 'pickup', kind: 'ration', x: 31.5, y: 14.5 },
    { type: 'pickup', kind: 'ammo', x: 35.5, y: 12.5 },
    { type: 'pickup', kind: 'ammo', x: 35.5, y: 14.5 },
    // Arena: medkits in the far (north) corners, ammo in the near (south) corners, each behind a pillar from the lift.
    { type: 'pickup', kind: 'medkit', x: 27.5, y: 2.5 },
    { type: 'pickup', kind: 'medkit', x: 36.5, y: 2.5 },
    { type: 'pickup', kind: 'ammo', x: 27.5, y: 10.5 },
    { type: 'pickup', kind: 'ammo', x: 36.5, y: 10.5 },

    // ---- Decor, all solid, off every door line, patrol leg, pushwall path and the switch front (14,19).
    // Start cellar: coal barrels.
    { type: 'decor', sprite: 'barrel', x: 4.5, y: 27.5, solid: true },
    { type: 'decor', sprite: 'barrel', x: 3.5, y: 27.6, solid: true },
    { type: 'decor', sprite: 'barrel', x: 4.6, y: 24.4, solid: true },
    // Guard room: table under the lamp, lockers on the east wall (backs 0.01 off it), a barrel in the corner.
    { type: 'decor', sprite: 'table', x: 18.5, y: 26.6, solid: true, facing: 'N' },
    { type: 'decor', sprite: 'locker', x: 21.85875, y: 23.5, solid: true, facing: 'W' },
    { type: 'decor', sprite: 'locker', x: 21.85875, y: 24.5, solid: true, facing: 'W' },
    { type: 'decor', sprite: 'barrel', x: 15.4, y: 27.6, solid: true },
    // Barracks: bunks along the west wall and in the south-east corner, the soldier's locker and a table. The east
    // side (x 8-10, y 13-17) stays clear: it is the way round behind both men.
    { type: 'decor', sprite: 'bunk', x: 3.235, y: 13.5, solid: true, facing: 'E' },
    { type: 'decor', sprite: 'bunk', x: 3.235, y: 15.5, solid: true, facing: 'E' },
    { type: 'decor', sprite: 'bunk', x: 10.765, y: 16.5, solid: true, facing: 'W' },
    { type: 'decor', sprite: 'bunk', x: 10.765, y: 14.5, solid: true, facing: 'W' },
    { type: 'decor', sprite: 'locker', x: 6.5, y: 12.14125, solid: true, facing: 'S' },
    { type: 'decor', sprite: 'locker', x: 5.5, y: 12.14125, solid: true, facing: 'S' },
    { type: 'decor', sprite: 'table', x: 5.5, y: 14.5, solid: true, facing: 'E' },
    // Store: barrels along the north and east walls; (16,15), the tile in front of the secret wall, and the lit row 15
    // stay clear.
    { type: 'decor', sprite: 'barrel', x: 16.4, y: 12.4, solid: true },
    { type: 'decor', sprite: 'barrel', x: 17.5, y: 12.4, solid: true },
    { type: 'decor', sprite: 'barrel', x: 18.6, y: 12.4, solid: true },
    { type: 'decor', sprite: 'barrel', x: 22.6, y: 12.4, solid: true },
    { type: 'decor', sprite: 'barrel', x: 22.6, y: 13.5, solid: true },
    { type: 'decor', sprite: 'barrel', x: 22.6, y: 17.6, solid: true },
    { type: 'decor', sprite: 'barrel', x: 16.4, y: 17.6, solid: true },
    // Armoury: lockers on the north wall, the gun table on the east wall.
    { type: 'decor', sprite: 'locker', x: 28.5, y: 15.14125, solid: true, facing: 'S' },
    { type: 'decor', sprite: 'locker', x: 29.5, y: 15.14125, solid: true, facing: 'S' },
    { type: 'decor', sprite: 'table', x: 30.5, y: 17.5, solid: true, facing: 'W' },
    // Gate hall: barrels in the west corners, a table by the south wall.
    { type: 'decor', sprite: 'barrel', x: 24.4, y: 21.4, solid: true },
    { type: 'decor', sprite: 'barrel', x: 35.6, y: 27.6, solid: true },
    { type: 'decor', sprite: 'table', x: 28.5, y: 27.6, solid: true, facing: 'N' },
  ],
  player: { x: 1.5, y: 25.5, facing: 'E' },
};
