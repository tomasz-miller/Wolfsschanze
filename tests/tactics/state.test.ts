import { describe, expect, it } from 'vitest';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import type { LevelObject } from '../../src/level/types';
import { canSee } from '../../src/sim/ai/perception';
import { ORDER_IDS, squadOf } from '../../src/sim/ai/tactics';
import type { Enemy, World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';
import { questionsFor } from '../../src/tactics/prompts';
import { QUESTIONS, buildRequest, feasibleOrders } from '../../src/tactics/state';

// Two rooms split by the wall column x = 8. An alert pair (0, 1) stands in the west room facing east, a lone guard (2)
// stands in the east room facing north. No doors, no alarm switch.
const ROOMS = [
  '########################',
  '#.......#..............#',
  '#.......#..............#',
  '#.......#..............#',
  '#.......#..............#',
  '#.......#..............#',
  '#.......#..............#',
  '########################',
];
const GUARDS: LevelObject[] = [
  { type: 'enemy', kind: 'guard', x: 6.5, y: 1.5, facing: 'E' },
  { type: 'enemy', kind: 'guard', x: 7.5, y: 1.5, facing: 'E' },
  { type: 'enemy', kind: 'soldier', x: 15.5, y: 1.5, facing: 'N' },
];
// Player coordinates that no other number in the request can match, raw or rounded to 0.1 tile.
const PLAYER = { x: 21.87, y: 6.38 };

function rooms(): World {
  const level = parseLevel({ id: 't', name: 'T', grid: ROOMS, objects: GUARDS, player: { x: 3, y: 4, facing: 'E' } });
  const w = createWorld(level, 7, DEFAULT_LOADOUT);
  w.player.pos = { ...PLAYER };
  for (const e of w.enemies) e.state = 'chase';
  return w;
}

const enemy = (w: World, id: number): Enemy => w.enemies.find((e) => e.id === id)!;

describe('squad state (Task 4)', () => {
  it('unseen player position never leaks', () => {
    const w = rooms();
    expect(squadOf(w, enemy(w, 0))).toBe(0);
    expect(squadOf(w, enemy(w, 1))).toBe(0);
    expect(canSee(w, enemy(w, 0))).toBe(false);
    expect(canSee(w, enemy(w, 1))).toBe(false);

    const json = JSON.stringify(buildRequest(w, 0));
    for (const s of ['21.87', '6.38', '21.9', '6.4']) expect(json).not.toContain(s);
    expect(json).not.toContain('playerSeenAt');
    // Nothing about the player beyond the squad's knowledge: no health, ammo or weapon.
    expect(json).not.toMatch(/ammo|weapon|playerHealth/i);

    // Member 1 walks into the east room and faces the player: now the squad knows where he is.
    const m = enemy(w, 1);
    m.pos = { x: 20.5, y: 3.5 };
    m.angle = Math.atan2(PLAYER.y - m.pos.y, PLAYER.x - m.pos.x);
    expect(canSee(w, m)).toBe(true);
    const req = buildRequest(w, 0);
    expect(req.state.playerSeenAt).toEqual([21.9, 6.4]);
    expect(req.state.members.map((x) => x.seesPlayer)).toEqual([false, true]);
    expect(JSON.stringify(req)).toContain('playerSeenAt');
  });

  it('request lists only living members', () => {
    const w = rooms();
    const both = buildRequest(w, 0).state;
    expect(both.members).toHaveLength(2);
    expect(both.partnerAlive).toBe(true);
    expect(both.members[0]).toMatchObject({ kind: 'guard', health: 25, state: 'chase', tile: [6.5, 1.5] });
    // The lone soldier in the other room is never part of squad 0.
    expect(both.members.some((x) => x.kind === 'soldier')).toBe(false);

    const dead = enemy(w, 0);
    dead.state = 'dead';
    dead.health = 0;
    enemy(w, 1).health = 13.6;
    enemy(w, 1).state = 'stand'; // a living member out of the fight is still reported, with its state as it is
    const one = buildRequest(w, 0).state;
    expect(one.members).toHaveLength(1);
    expect(one.members[0]).toMatchObject({ kind: 'guard', health: 14, state: 'stand', tile: [7.5, 1.5] });
    expect(one.partnerAlive).toBe(false);

    // A lone enemy has no partner at all.
    expect(buildRequest(w, 2).state.partnerAlive).toBeNull();
    expect(buildRequest(w, 2).state.members.map((x) => x.kind)).toEqual(['soldier']);

    // A squad without a living member gives an empty member list (Task 5 decides whether to send it).
    enemy(w, 1).state = 'dead';
    const none = buildRequest(w, 0).state;
    expect(none.members).toEqual([]);
    expect(none.playerSeenAt).toBeUndefined();
    expect(buildRequest(w, 99).state.members).toEqual([]);
  });

  it("reports each member's own lastSeen, rounded to 0.1 tile", () => {
    const w = rooms();
    enemy(w, 0).lastSeen = { x: 9.94, y: 4.12 };
    const [a, b] = buildRequest(w, 0).state.members;
    expect(a!.lastSeen).toEqual([9.9, 4.1]);
    expect(a!.distanceToLastSeen).toBe(4.3); // hypot(3.44, 2.62) = 4.32
    expect(b!.lastSeen).toBeNull();
    expect(b!.distanceToLastSeen).toBeNull();
  });

  it('counts heard player shots of the last 3 s only', () => {
    const w = rooms();
    w.tick = 1000;
    w.playerShots.push(
      { tick: 1000 - 181, heard: true }, // older than 3 s
      { tick: 1000 - 179, heard: true },
      { tick: 1000 - 20, heard: false },
      { tick: 1000, heard: true, weight: 6 / 16 },
    );
    expect(buildRequest(w, 0).state.heardShotsLast3s).toBe(2);
  });

  it('alarm, switch steps and doors from the squad', () => {
    const level = parseLevel(TEST_LEVEL);
    const w = createWorld(level, 3, DEFAULT_LOADOUT);
    const g = w.enemies.find((e) => e.pos.x === 5.5 && e.pos.y === 1.5)!;
    g.state = 'search';
    const s = buildRequest(w, squadOf(w, g)).state;
    // (5,1) → (5,2) → (4,2) → (3,2) → (2,2) → (1,2), the tile in front of the switch at (0,2).
    expect(s.alarmSwitchSteps).toBe(5);
    // Doors (7,2) at 3 steps and (12,2) at 8 steps.
    expect(s.doorsWithin8).toBe(2);
    expect(s.alarm).toBe('off');
    w.alarm.active = true;
    expect(buildRequest(w, squadOf(w, g)).state.alarm).toBe('on');

    // No switch in the level: null.
    expect(buildRequest(rooms(), 0).state.alarmSwitchSteps).toBeNull();
    expect(buildRequest(rooms(), 0).state.doorsWithin8).toBe(0);
  });

  it('a closed locked door blocks the alarm route and is not counted, as enemies plan', () => {
    // The only way from the guard to the switch at (9,2) runs through the brass door at (4,2).
    const grid = ['##########', '#...#....#', '#...B....A', '#...#....#', '##########'];
    const objects: LevelObject[] = [{ type: 'enemy', kind: 'guard', x: 1.5, y: 2.5, facing: 'E' }];
    const w = createWorld(parseLevel({ id: 't', name: 'T', grid, objects, player: { x: 6, y: 2, facing: 'W' } }), 1, DEFAULT_LOADOUT);
    w.enemies[0]!.state = 'chase';
    const door = w.doors.find((d) => d.x === 4 && d.y === 2)!;
    expect(door.lock).toBe('brass');

    const closed = buildRequest(w, 0).state;
    expect(closed.alarmSwitchSteps).toBeNull();
    expect(closed.doorsWithin8).toBe(0);

    // Held open, the runner can pass: (1,2) → … → (8,2), the tile in front of the switch.
    door.open = 1;
    door.state = 'open';
    const open = buildRequest(w, 0).state;
    expect(open.alarmSwitchSteps).toBe(7);
    expect(open.doorsWithin8).toBe(1);
  });

  it('situation is a short English summary of the fields', () => {
    const s = buildRequest(rooms(), 0).state;
    expect(typeof s.situation).toBe('string');
    expect(s.situation.length).toBeGreaterThan(0);
    expect(s.situation.length).toBeLessThan(200);
  });

  it('questions use ORDER_IDS as criteria keys in order, aggression has three levels', () => {
    expect(Object.keys(QUESTIONS.order.criteria)).toEqual([...ORDER_IDS]);
    expect(QUESTIONS.order.type).toBe('choice');
    expect(QUESTIONS.aggression.type).toBe('score');
    expect(QUESTIONS.aggression.criteria).toHaveLength(3);
    expect(buildRequest(rooms(), 0).questions).toBe(questionsFor(QUESTIONS, feasibleOrders(rooms(), 0)));
  });

  it('building a request changes nothing in the world', () => {
    const w = rooms();
    const rng = w.rng.getState();
    const before = JSON.stringify({ ...w, rng: undefined, grid: undefined, level: undefined });
    buildRequest(w, 0);
    expect(w.rng.getState()).toBe(rng);
    expect(JSON.stringify({ ...w, rng: undefined, grid: undefined, level: undefined })).toBe(before);
  });
});
