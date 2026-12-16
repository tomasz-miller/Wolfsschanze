import { describe, expect, it } from 'vitest';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { squadOf } from '../../src/sim/ai/tactics';
import type { Enemy, World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';
import { parseAb } from '../../src/tactics/ab';
import { DEFAULT_PROMPT_ID, PROMPTS } from '../../src/tactics/prompts';
import { type MemberState, type SquadState, buildRequest } from '../../src/tactics/state';

type State = Omit<SquadState, 'situation'>;

const member = (over: Partial<MemberState> = {}): MemberState => ({
  kind: 'guard',
  health: 25,
  state: 'chase',
  tile: [10.5, 4.5],
  seesPlayer: false,
  lastSeen: null,
  distanceToLastSeen: null,
  ...over,
});

/** The draft's worked example (a real log state, tick 1940, squad 1). */
const EXAMPLE: State = {
  members: [
    member({ seesPlayer: true, lastSeen: [15.5, 5.5], distanceToLastSeen: 5.1 }),
    member({ tile: [9.5, 6.5], lastSeen: [12.5, 6.5], distanceToLastSeen: 3 }),
  ],
  playerSeenAt: [15.5, 5.5],
  heardShotsLast3s: 0,
  alarm: 'off',
  alarmSwitchSteps: 10,
  doorsWithin8: 3,
  partnerAlive: true,
};

const v2 = (s: Partial<State>, total = 2): string => PROMPTS.v2.situation({ ...EXAMPLE, ...s }, total);

describe('prompt v2 (AI-PROMPT Task 8)', () => {
  it('is registered next to v1, which stays the default', () => {
    expect(PROMPTS.v2.id).toBe('v2');
    expect(DEFAULT_PROMPT_ID).toBe('v1');
    expect(parseAb('?dev&ab=v1,v2')).toEqual(['v1', 'v2']);
  });

  it('asks the same questions as v1: order keys in the same order, three aggression levels', () => {
    const { order, aggression } = PROMPTS.v2.questions;
    const v1 = PROMPTS.v1.questions;
    expect(order.type).toBe('choice');
    expect(aggression.type).toBe('score');
    expect(Object.keys(order.criteria)).toEqual(Object.keys(v1.order.criteria));
    expect(aggression.criteria).toHaveLength(3);
  });

  it('gives the worked example exactly, and v1 is unchanged for the same state', () => {
    expect(PROMPTS.v2.situation(EXAMPLE, 2)).toBe(
      '2 of 2 alive: guard 100% health, guard 100% health. Player in sight, 5.1 tiles from the nearest member. ' +
        '0 shots heard in the last 3 s. Alarm off, switch 10 steps away. 3 doors near.',
    );
    expect(PROMPTS.v1.situation(EXAMPLE, 2)).toBe(
      '2 of 2 alive, player in sight, 0 shots heard, alarm off, switch 10 steps away, 3 doors near.',
    );
  });

  it('health is a rounded percentage of the kind’s full health, members in order', () => {
    const s = v2({ members: [member({ kind: 'soldier', health: 30 }), member({ kind: 'dog', health: 1 })] }, 3);
    expect(s.startsWith('2 of 3 alive: soldier 67% health, dog 7% health. ')).toBe(true);
  });

  it('uses the singular for one shot and one door, and "No doors near." for none', () => {
    expect(v2({ heardShotsLast3s: 1 })).toContain(' 1 shot heard in the last 3 s. ');
    expect(v2({ heardShotsLast3s: 2 })).toContain(' 2 shots heard in the last 3 s. ');
    expect(v2({ doorsWithin8: 1 }).endsWith(' 1 door near.')).toBe(true);
    expect(v2({ doorsWithin8: 0 }).endsWith(' No doors near.')).toBe(true);
  });

  it('says the alarm is on, or that no switch is near', () => {
    expect(v2({ alarm: 'on' })).toContain(' Alarm on. ');
    expect(v2({ alarm: 'on', alarmSwitchSteps: null })).toContain(' Alarm on. ');
    expect(v2({ alarmSwitchSteps: null })).toContain(' Alarm off, no switch near. ');
  });

  it('out of sight gives the nearest last-seen distance; never seen gives an unknown position', () => {
    const away = v2({
      playerSeenAt: undefined,
      members: [
        member({ lastSeen: [3, 3], distanceToLastSeen: 7.25 }),
        member({ lastSeen: [4, 4], distanceToLastSeen: 4 }),
        member(),
      ],
    }, 3);
    expect(away).toContain('. Player out of sight, last seen 4.0 tiles away. ');
    const { playerSeenAt: _, ...unseen } = EXAMPLE;
    expect(PROMPTS.v2.situation({ ...unseen, members: [member(), member()] }, 2)).toContain(
      '. Player position unknown. ',
    );
  });

  it('in sight uses the nearest member that sees him', () => {
    const s = v2({
      members: [
        member({ lastSeen: [1, 1], distanceToLastSeen: 1.2 }),
        member({ seesPlayer: true, lastSeen: [9, 9], distanceToLastSeen: 8.04 }),
        member({ seesPlayer: true, lastSeen: [9, 9], distanceToLastSeen: 6.3 }),
      ],
    }, 3);
    expect(s).toContain('. Player in sight, 6.3 tiles from the nearest member. ');
  });

  it('with no living member says so, as v1', () => {
    expect(v2({ members: [] })).toBe('No member alive.');
  });
});

// The bench fixture worlds (tests/tactics/benchFixtures.test.ts), built here with v2 for the size check.
function testLevel(): World {
  const w = createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT);
  w.tick = 600;
  return w;
}
const enemy = (w: World, id: number): Enemy => w.enemies.find((e) => e.id === id)!;
const face = (e: Enemy, x: number, y: number): void => {
  e.angle = Math.atan2(y - e.pos.y, x - e.pos.x);
};
const pair = (a: Enemy, b: Enemy): void => {
  a.partner = b.id;
  b.partner = a.id;
};

/** lone-chase.json's world: one member, all six orders feasible (the longest v2 request of the three). */
function loneChase(): { w: World; squad: number } {
  const w = testLevel();
  const g = enemy(w, 0);
  w.player.pos = { x: 3.5, y: 2.5 };
  g.state = 'chase';
  g.health = 17;
  face(g, w.player.pos.x, w.player.pos.y);
  g.lastSeen = { ...w.player.pos };
  return { w, squad: squadOf(w, g) };
}

/** pair-heard.json's world: the largest v1 fixture (two members, five feasible orders). */
function pairHeard(): { w: World; squad: number } {
  const w = testLevel();
  const a = enemy(w, 1);
  const b = enemy(w, 2);
  b.pos = { x: 17.5, y: 2.5 };
  pair(a, b);
  w.player.pos = { x: 3.5, y: 2.5 };
  w.playerShots.push(
    { tick: 400, heard: true },
    { tick: 560, heard: true },
    { tick: 575, heard: true },
    { tick: 590, heard: false },
    { tick: 595, heard: true },
  );
  for (const e of [a, b]) {
    e.state = 'alerted';
    e.lastSeen = { x: 3.5, y: 2.5 };
    face(e, 3.5, 2.5);
  }
  return { w, squad: squadOf(w, a) };
}

const bytes = (v: unknown): number => new TextEncoder().encode(JSON.stringify(v)).length;

describe('prompt v2 request size (AI-PROMPT Task 8)', () => {
  it('the v2 request for the largest bench fixtures is under the server body limit of 64 KiB', () => {
    for (const { w, squad } of [loneChase(), pairHeard()]) {
      const v2 = bytes(buildRequest(w, squad, PROMPTS.v2));
      expect(v2).toBeLessThan(64 * 1024);
      // v2 carries more text than v1 for the same world.
      expect(v2).toBeGreaterThan(bytes(buildRequest(w, squad)));
    }
  });
});
