import { describe, expect, it } from 'vitest';
import {
  STEP_DISTANCE,
  createFootsteps,
  routeEvents,
  type AudioSink,
  type SfxId,
} from '../../src/audio/audioSystem';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { DEFAULT_LOADOUT, createWorld, step } from '../../src/sim/world';
import type { Command, SimEvent, World } from '../../src/sim/types';

interface Played {
  id: SfxId;
  gain: number;
  pan: number;
}

function fakeSink(): AudioSink & { plays: Played[]; loops: { id: 'siren'; on: boolean }[] } {
  const plays: Played[] = [];
  const loops: { id: 'siren'; on: boolean }[] = [];
  return {
    plays,
    loops,
    play: (id, gain, pan) => void plays.push({ id, gain, pan }),
    loop: (id, on) => void loops.push({ id, on }),
    setVolume: () => undefined,
    unlock: () => undefined,
  };
}

function newWorld(): World {
  return createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT);
}

const WALK: Command = { forward: 1, strafe: 0, turn: 0, fire: false, use: false };
const IDLE_CMD: Command = { forward: 0, strafe: 0, turn: 0, fire: false, use: false };

describe('audio routing', () => {
  it('shot routes to weapon sfx', () => {
    const w = newWorld();
    const sink = fakeSink();
    const ev: SimEvent[] = [{ t: 'shot', by: 'player', weapon: 'pistol', pos: { ...w.player.pos } }];
    routeEvents(ev, w, sink);
    expect(sink.plays.map((p) => p.id)).toEqual(['pistol']);
  });

  it('knife plays knife not shot', () => {
    const w = newWorld();
    const sink = fakeSink();
    routeEvents([{ t: 'shot', by: 'player', weapon: 'knife', pos: { ...w.player.pos } }], w, sink);
    expect(sink.plays.map((p) => p.id)).toEqual(['knife']);
  });

  it('far event quieter', () => {
    const w = newWorld();
    const sink = fakeSink();
    const p = w.player.pos;
    routeEvents([{ t: 'shot', by: 'player', weapon: 'pistol', pos: { x: p.x + 1, y: p.y } }], w, sink);
    routeEvents([{ t: 'shot', by: 'player', weapon: 'pistol', pos: { x: p.x + 10, y: p.y } }], w, sink);
    const [near, far] = sink.plays;
    expect(near!.gain).toBeCloseTo(1 / 1.15, 6);
    expect(far!.gain).toBeCloseTo(1 / 2.5, 6);
    expect(far!.gain).toBeLessThan(near!.gain);
  });

  it('left source pans left', () => {
    const w = newWorld();
    w.player.angle = 0; // facing east, screen right = south (+y)
    const sink = fakeSink();
    const p = w.player.pos;
    routeEvents([{ t: 'shot', by: 'player', weapon: 'pistol', pos: { x: p.x, y: p.y - 3 } }], w, sink);
    routeEvents([{ t: 'shot', by: 'player', weapon: 'pistol', pos: { x: p.x, y: p.y + 3 } }], w, sink);
    expect(sink.plays[0]!.pan).toBeCloseTo(-1, 6);
    expect(sink.plays[1]!.pan).toBeCloseTo(1, 6);
  });

  it('alarm starts siren loop', () => {
    const w = newWorld();
    const sink = fakeSink();
    routeEvents([{ t: 'alarm' }], w, sink);
    expect(sink.loops).toEqual([{ id: 'siren', on: true }]);
    expect(sink.plays).toEqual([]);
  });

  it('door open and close route to distinct sfx', () => {
    const w = newWorld();
    const sink = fakeSink();
    routeEvents(
      [
        { t: 'door', x: 7, y: 2, open: true },
        { t: 'door', x: 7, y: 2, open: false },
      ],
      w,
      sink,
    );
    expect(sink.plays.map((p) => p.id)).toEqual(['doorOpen', 'doorClose']);
  });

  it('elevator routes to elevator sfx', () => {
    const w = newWorld();
    const sink = fakeSink();
    routeEvents([{ t: 'levelComplete' }], w, sink);
    expect(sink.plays.map((p) => p.id)).toEqual(['elevator']);
  });

  it('routes enemy shots by kind and hurt only for player hits', () => {
    const w = newWorld();
    const sink = fakeSink();
    const pos = { ...w.player.pos };
    w.enemies.push(
      { id: 90, kind: 'soldier', pos, angle: 0, health: 10, state: 'idle' } as unknown as World['enemies'][number],
      { id: 91, kind: 'guard', pos, angle: 0, health: 10, state: 'idle' } as unknown as World['enemies'][number],
    );
    routeEvents(
      [
        { t: 'shot', by: 90, weapon: 'pistol', pos },
        { t: 'shot', by: 91, weapon: 'pistol', pos },
        { t: 'hit', target: 90, dmg: 5 },
        { t: 'hit', target: 'player', dmg: 5 },
        { t: 'lampBroken', light: 0 },
        { t: 'bossDown' },
      ],
      w,
      sink,
    );
    expect(sink.plays.map((p) => p.id)).toEqual(['enemyRifle', 'enemyPistol', 'hurt']);
  });
});

describe('footsteps', () => {
  it('walking emits footsteps every 0.55 tiles', () => {
    const w = newWorld();
    const sink = fakeSink();
    const fs = createFootsteps();
    fs.update(w, sink);
    const start = { ...w.player.pos };
    let dist = 0;
    let prev = { ...start };
    for (let i = 0; i < 50; i++) {
      step(w, WALK);
      dist += Math.hypot(w.player.pos.x - prev.x, w.player.pos.y - prev.y);
      prev = { ...w.player.pos };
      fs.update(w, sink);
    }
    expect(dist).toBeGreaterThan(2);
    expect(STEP_DISTANCE).toBe(0.55);
    expect(sink.plays.every((p) => p.id === 'step' && p.gain === 1 && p.pan === 0)).toBe(true);
    expect(Math.abs(sink.plays.length - Math.floor(dist / STEP_DISTANCE))).toBeLessThanOrEqual(1);
    expect(sink.plays.length).toBeGreaterThan(0);
  });

  it('standing still emits no footsteps', () => {
    const w = newWorld();
    const sink = fakeSink();
    const fs = createFootsteps();
    for (let i = 0; i < 30; i++) {
      step(w, IDLE_CMD);
      fs.update(w, sink);
    }
    expect(sink.plays).toEqual([]);
  });

  it('teleport resets accumulator without a step', () => {
    const w = newWorld();
    const sink = fakeSink();
    const fs = createFootsteps();
    fs.update(w, sink);
    w.player.pos = { x: w.player.pos.x + 5, y: w.player.pos.y };
    fs.update(w, sink);
    expect(sink.plays).toEqual([]);
  });
});
