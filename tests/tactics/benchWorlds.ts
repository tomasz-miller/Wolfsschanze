import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import type { Enemy, World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';

/**
 * The three bench worlds (tools/tactics-server/fixtures*), built as in tests/tactics/benchFixtures.test.ts, whose own
 * builders stay inline: that test checks each world on the way (positions, sight) and is not changed. Keep the two in
 * step; benchFixturesV2.test.ts checks that these worlds give the committed v1 fixtures too.
 */

// The project has no Node types (tsconfig `types: []`), so node:fs comes through a non-literal dynamic import, typed
// here by the four calls the fixture tests make.
export interface NodeFs {
  existsSync(path: URL): boolean;
  readFileSync(path: URL, encoding: 'utf8'): string;
  writeFileSync(path: URL, data: string): void;
  mkdirSync(path: URL, options: { recursive: true }): void;
}
const NODE_FS = 'node:fs';
export const nodeFs = async (): Promise<NodeFs> => (await import(/* @vite-ignore */ NODE_FS)) as NodeFs;
export const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;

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

/** A world and the enemy whose squad the fixture asks about. */
export interface BenchWorld {
  world: World;
  asker: Enemy;
}

/** lone-chase: a lone guard in chase that sees the player. */
export function loneChase(): BenchWorld {
  const w = testLevel();
  const g = enemy(w, 0);
  w.player.pos = { x: 3.5, y: 2.5 };
  g.state = 'chase';
  g.health = 17;
  face(g, w.player.pos.x, w.player.pos.y);
  g.lastSeen = { ...w.player.pos };
  return { world: w, asker: g };
}

/** pair-heard: an alerted pair in the right room that heard shots but cannot see the player. */
export function pairHeard(): BenchWorld {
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
  return { world: w, asker: a };
}

/** pair-alarm: a pair in the left room with the alarm on and one member dead. */
export function pairAlarm(): BenchWorld {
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
  w.player.pos = { x: 15.5, y: 2.5 };
  a.state = 'search';
  a.health = 13;
  a.lastSeen = { x: 9.5, y: 2.5 };
  face(a, 9.5, 2.5);
  return { world: w, asker: a };
}

/** Fixture file name → world builder, in file name order. */
export const BENCH_WORLDS: readonly (readonly [string, () => BenchWorld])[] = [
  ['lone-chase.json', loneChase],
  ['pair-alarm.json', pairAlarm],
  ['pair-heard.json', pairHeard],
];
