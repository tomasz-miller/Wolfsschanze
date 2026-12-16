import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import type { LevelObject } from '../../src/level/types';
import type { World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';
import { httpClient } from '../../src/tactics/client';
import { TelemetryRecorder, endRunOnPageHide, type TelemetryPayload } from '../../src/tactics/telemetry';

/** A reload mid-level (AI-PROMPT final review, item 3): the run ends once and its POSTs outlive the page. */

const HALL = ['######', '#....#', '######'];
const GUARD: LevelObject[] = [{ type: 'enemy', kind: 'guard', x: 4.5, y: 1.5, facing: 'W' }];
const mk = (): World =>
  createWorld(
    parseLevel({ id: 't', name: 'Hall', grid: HALL, objects: GUARD, player: { x: 1.5, y: 1.5, facing: 'E' } }),
    5,
    DEFAULT_LOADOUT,
  );

function sink() {
  const sent: TelemetryPayload[] = [];
  return { send: (m: TelemetryPayload) => void sent.push(m), sent };
}

/** An event target that keeps its listeners, so the test can fire `pagehide` itself. */
function fakeWindow() {
  const listeners = new Map<string, (() => void)[]>();
  return {
    addEventListener(type: string, fn: () => void) {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    fire(type: string) {
      for (const fn of listeners.get(type) ?? []) fn();
    },
    count: (type: string) => (listeners.get(type) ?? []).length,
  };
}

describe('telemetry on a page reload (AI-PROMPT final review)', () => {
  it('httpClient.log posts with keepalive, so a POST sent on pagehide outlives the page', async () => {
    const seen: RequestInit[] = [];
    const f = ((_: unknown, init?: RequestInit) => {
      seen.push(init ?? {});
      return Promise.resolve(new Response(null, { status: 204 }));
    }) as typeof fetch;
    const c = httpClient('http://h:1', f);
    await c.log({ v: 1 });
    await c.decide({ state: {}, questions: {} } as never, new AbortController().signal).catch(() => undefined);
    expect(seen[0]!.keepalive).toBe(true);
    // Only the run log: a decision is useless once the page is gone.
    expect(seen[1]!.keepalive).toBeUndefined();
  });

  it('endRun is idempotent: a second endRun of the same run sends nothing', () => {
    const w = mk();
    const s = sink();
    const rec = new TelemetryRecorder(s);
    rec.startLevel(1);
    rec.afterStep([], w, []);
    rec.endRun('died');
    const n = s.sent.length;
    rec.endRun('abandoned');
    rec.endRun('abandoned');
    expect(s.sent.length).toBe(n);
    expect(s.sent.filter((m) => m.type === 'run')).toHaveLength(1);
  });

  it('pagehide ends the open run as abandoned, once, however often it fires', () => {
    const w = mk();
    const s = sink();
    const rec = new TelemetryRecorder(s);
    const win = fakeWindow();
    endRunOnPageHide(win, rec);
    expect(win.count('pagehide')).toBe(1);
    rec.startLevel(1);
    w.tick = 42;
    rec.afterStep([], w, []);
    win.fire('pagehide');
    win.fire('pagehide');
    const runs = s.sent.filter((m): m is Extract<TelemetryPayload, { type: 'run' }> => m.type === 'run');
    expect(runs.map((m) => [m.run.result, m.run.ticks])).toEqual([['abandoned', 42]]);
  });

  it('pagehide after the run already ended (death) sends nothing more', () => {
    const w = mk();
    const s = sink();
    const rec = new TelemetryRecorder(s);
    const win = fakeWindow();
    endRunOnPageHide(win, rec);
    rec.startLevel(1);
    rec.afterStep([], w, []);
    rec.endRun('died');
    const n = s.sent.length;
    win.fire('pagehide');
    expect(s.sent.length).toBe(n);
  });
});
