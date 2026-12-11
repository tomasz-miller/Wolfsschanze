import { describe, expect, it } from 'vitest';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { canSee } from '../../src/sim/ai/perception';
import { squadOf } from '../../src/sim/ai/tactics';
import type { Enemy, World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';
import { type DecisionRequest, buildRequest } from '../../src/tactics/state';

/**
 * The saved game requests that tools/tactics-server/bench.py times (Task 9). Each fixture file must equal the request
 * that buildRequest gives today; `WRITE_FIXTURES=1 npx vitest run tests/tactics/benchFixtures.test.ts` rewrites them.
 */

// The project has no Node types (tsconfig `types: []`), so node:fs comes through a non-literal dynamic import, typed
// here by the four calls this file makes.
interface NodeFs {
  existsSync(path: URL): boolean;
  readFileSync(path: URL, encoding: 'utf8'): string;
  writeFileSync(path: URL, data: string): void;
  mkdirSync(path: URL, options: { recursive: true }): void;
}
const NODE_FS = 'node:fs';
const nodeFs = async (): Promise<NodeFs> => (await import(/* @vite-ignore */ NODE_FS)) as NodeFs;
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;

const FIXTURES = new URL('../../tools/tactics-server/fixtures/', import.meta.url);

async function matchesFixture(name: string, request: DecisionRequest): Promise<void> {
  const fs = await nodeFs();
  const file = new URL(name, FIXTURES);
  const text = `${JSON.stringify(request, null, 2)}\n`;
  if (env.WRITE_FIXTURES === '1') {
    fs.mkdirSync(FIXTURES, { recursive: true });
    fs.writeFileSync(file, text);
  }
  expect(fs.existsSync(file), `${name} is missing: run with WRITE_FIXTURES=1`).toBe(true);
  expect(fs.readFileSync(file, 'utf8')).toBe(text);
}

/** TEST_LEVEL at tick 600 (10 s in). Guards: 0 at (5.5, 1.5) left room, 1 at (16.5, 1.5) right room, 2 at (14.5, 6.5). */
function testLevel(): World {
  const w = createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT);
  w.tick = 600;
  return w;
}

const enemy = (w: World, id: number): Enemy => w.enemies.find((e) => e.id === id)!;

function face(e: Enemy, x: number, y: number): void {
  e.angle = Math.atan2(y - e.pos.y, x - e.pos.x);
}

function pair(a: Enemy, b: Enemy): void {
  a.partner = b.id;
  b.partner = a.id;
}

describe('benchmark fixtures (Task 9)', () => {
  it('lone-chase.json: a lone guard in chase that sees the player', async () => {
    const w = testLevel();
    const g = enemy(w, 0);
    expect(g.pos).toEqual({ x: 5.5, y: 1.5 });
    expect(g.partner).toBeUndefined();
    w.player.pos = { x: 3.5, y: 2.5 };
    g.state = 'chase';
    g.health = 17;
    face(g, w.player.pos.x, w.player.pos.y);
    g.lastSeen = { ...w.player.pos };
    expect(canSee(w, g)).toBe(true);

    const req = buildRequest(w, squadOf(w, g));
    expect(req.state.members).toHaveLength(1);
    expect(req.state.playerSeenAt).toEqual([3.5, 2.5]);
    expect(req.state.partnerAlive).toBeNull();
    expect(req.state.alarm).toBe('off');
    await matchesFixture('lone-chase.json', req);
  });

  it('pair-heard.json: an alerted pair in the right room that heard shots but cannot see the player', async () => {
    const w = testLevel();
    const a = enemy(w, 1);
    const b = enemy(w, 2);
    b.pos = { x: 17.5, y: 2.5 };
    pair(a, b);
    // The player fired from the left room; both doors of the corridor are shut between them.
    w.player.pos = { x: 3.5, y: 2.5 };
    w.playerShots.push(
      { tick: 400, heard: true }, // older than 3 s: not counted
      { tick: 560, heard: true },
      { tick: 575, heard: true },
      { tick: 590, heard: false },
      { tick: 595, heard: true },
    );
    for (const e of [a, b]) {
      e.state = 'alerted';
      e.lastSeen = { x: 3.5, y: 2.5 };
      face(e, 3.5, 2.5);
      expect(canSee(w, e)).toBe(false);
    }

    const req = buildRequest(w, squadOf(w, a));
    expect(req.state.members).toHaveLength(2);
    expect(req.state.playerSeenAt).toBeUndefined();
    expect(req.state.heardShotsLast3s).toBe(3);
    expect(req.state.partnerAlive).toBe(true);
    await matchesFixture('pair-heard.json', req);
  });

  it('pair-alarm.json: a pair in the left room with the alarm on and one member dead', async () => {
    const w = testLevel();
    const a = enemy(w, 0);
    const b = enemy(w, 2);
    b.pos = { x: 6.5, y: 2.5 };
    pair(a, b);
    b.state = 'dead';
    b.health = 0;
    b.deathTick = 480;
    w.alarm.active = true;
    w.alarm.tick = 500;
    // Last seen in the corridor; the player is now in the right room behind the shut door.
    w.player.pos = { x: 15.5, y: 2.5 };
    a.state = 'search';
    a.health = 13;
    a.lastSeen = { x: 9.5, y: 2.5 };
    face(a, 9.5, 2.5);
    expect(canSee(w, a)).toBe(false);

    const req = buildRequest(w, squadOf(w, a));
    expect(req.state.members).toHaveLength(1);
    expect(req.state.playerSeenAt).toBeUndefined();
    expect(req.state.alarm).toBe('on');
    expect(req.state.partnerAlive).toBe(false);
    expect(req.state.alarmSwitchSteps).not.toBeNull();
    await matchesFixture('pair-alarm.json', req);
  });
});
