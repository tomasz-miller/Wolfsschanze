import { describe, expect, it } from 'vitest';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import type { World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';
import {
  HEALTH_PROMPT_TIMEOUT_MS,
  HEALTH_TIMEOUT_MS,
  REQUEST_TIMEOUT_MS,
  TacticsAdvisor,
} from '../../src/tactics/advisor';
import { HttpStatusError, type TacticsClient } from '../../src/tactics/client';
import type { DecisionLogEntry } from '../../src/tactics/log';
import type { DecisionRequest } from '../../src/tactics/state';

// TEST_LEVEL has three lone guards (ids 0, 1, 2); in chase they are squads 0, 1 and 2.
function world(): World {
  const w = createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT);
  for (const e of w.enemies) e.state = 'chase';
  return w;
}

interface Call {
  req: DecisionRequest;
  signal: AbortSignal;
  resolve(v: unknown): void;
  reject(e: unknown): void;
}

/** A client whose decide promises the test settles by hand. */
function fakeClient(
  opts: { health?: (signal?: AbortSignal) => Promise<boolean>; permission?: TacticsClient['permission'] } = {},
) {
  const calls: Call[] = [];
  let healthCalls = 0;
  const client: TacticsClient = {
    health: (signal) => {
      healthCalls++;
      return opts.health ? opts.health(signal) : Promise.resolve(true);
    },
    decide: (req, signal) => new Promise((resolve, reject) => calls.push({ req, signal, resolve, reject })),
    ...(opts.permission ? { permission: opts.permission } : {}),
  };
  return { client, calls, healthCalls: () => healthCalls };
}

/**
 * Injected timers on a virtual clock: nothing fires until the test calls advance or fireAll. `delays` lists the ms of
 * every timer set, in order.
 */
function fakeTimers() {
  const pending = new Map<number, { fn: () => void; due: number }>();
  const delays: number[] = [];
  let next = 1;
  let clock = 0;
  const run = (ids: number[]): void => {
    const fns = ids.map((id) => pending.get(id)!.fn);
    for (const id of ids) pending.delete(id);
    for (const f of fns) f();
  };
  return {
    setTimer: (fn: () => void, ms: number): unknown => {
      delays.push(ms);
      pending.set(next, { fn, due: clock + ms });
      return next++;
    },
    clearTimer: (h: unknown): void => void pending.delete(h as number),
    fireAll: (): void => run([...pending.keys()]),
    advance(ms: number): void {
      clock += ms;
      run([...pending].filter(([, t]) => t.due <= clock).map(([id]) => id));
    },
    count: () => pending.size,
    delays: (): readonly number[] => delays,
  };
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

const answer = (hold = 1) => ({
  answers: {
    order: { probabilities: { hold, push: 1 - hold } },
    aggression: { probabilities: { '0': 0.2, '1': 0.5, '2': 0.3 } },
  },
});

async function connected(log?: (e: DecisionLogEntry) => void, now?: () => number) {
  const fake = fakeClient();
  const timers = fakeTimers();
  const a = new TacticsAdvisor(fake.client, log, { now, setTimer: timers.setTimer, clearTimer: timers.clearTimer });
  a.enable(true);
  await flush();
  a.startLevel(1);
  expect(a.status).toBe('connected');
  return { a, ...fake, timers };
}

describe('TacticsAdvisor (Task 5)', () => {
  it('off sends nothing', async () => {
    const fake = fakeClient();
    const a = new TacticsAdvisor(fake.client);
    const w = world();
    a.startLevel(1);
    for (let t = 0; t < 1000; t += 60) {
      w.tick = t;
      a.tick(w);
    }
    expect(a.status).toBe('off');
    expect(fake.calls.length).toBe(0);
    expect(fake.healthCalls()).toBe(0);
    expect(a.take(w)).toEqual([]);

    // While the health check is pending ('checking') nothing is sent either.
    let ok!: (v: boolean) => void;
    const slow = fakeClient({ health: () => new Promise((r) => (ok = r)) });
    const b = new TacticsAdvisor(slow.client);
    b.enable(true);
    expect(b.status).toBe('checking');
    await flush(); // past the permission step: health() is pending
    expect(b.status).toBe('checking');
    b.tick(w);
    expect(slow.calls.length).toBe(0);
    // Switched off before the check answers: the late answer changes nothing.
    b.enable(false);
    ok(true);
    await flush();
    expect(b.status).toBe('off');
    b.tick(w);
    expect(slow.calls.length).toBe(0);
  });

  it('one request in flight per squad', async () => {
    const { a, calls } = await connected();
    const w = world();
    a.tick(w);
    expect(calls.length).toBe(3);
    expect(calls.every((c) => c.req.state.members.length === 1)).toBe(true);

    w.tick = 200; // past the period: only the requests in flight hold the squads back
    a.tick(w);
    expect(calls.length).toBe(3);

    calls[1]!.resolve(answer());
    await flush();
    w.tick = 201;
    a.tick(w);
    expect(calls.length).toBe(4); // only squad 1 asks again
    expect(a.take(w).map((s) => s.squad)).toEqual([1]);
  });

  it('respects the 120-tick period', async () => {
    const { a, calls } = await connected();
    const w = world();
    a.tick(w);
    for (const c of calls) c.resolve(answer());
    await flush();
    w.tick = 119;
    a.tick(w);
    expect(calls.length).toBe(3);
    w.tick = 120;
    a.tick(w);
    expect(calls.length).toBe(6);
  });

  it('drops answers older than 240 ticks', async () => {
    const w = world();
    {
      const { a, calls } = await connected();
      a.tick(w);
      for (const c of calls) c.resolve(answer());
      await flush();
      w.tick = 240;
      expect(a.take(w).map((s) => s.squad)).toEqual([0, 1, 2]);
      expect(a.take(w)).toEqual([]); // taken once
    }
    {
      w.tick = 0;
      const { a, calls } = await connected();
      a.tick(w);
      for (const c of calls) c.resolve(answer());
      await flush();
      w.tick = 241;
      expect(a.take(w)).toEqual([]);
      w.tick = 240; // never comes back once dropped
      expect(a.take(w)).toEqual([]);
    }
  });

  it('pause with a request in flight does not stack requests', async () => {
    const { a, calls, timers } = await connected();
    const w = world();
    w.tick = 1000;
    a.tick(w);
    expect(calls.length).toBe(3);

    // Paused: no tick or take calls and world.tick stands still. Squad 0 answers, squad 1 times out (wall time runs
    // on), squad 2 stays in flight.
    calls[0]!.resolve(answer(0.25));
    await flush();
    const late1 = calls[1]!;
    timers.fireAll();
    expect(late1.signal.aborted).toBe(true);
    expect(calls[2]!.signal.aborted).toBe(true); // squad 2's timer fired too (squad 0's was cleared on its answer)
    late1.resolve(answer()); // too late, after its own timeout
    await flush();
    expect(a.status).toBe('connected');

    // Resume a few ticks later: nothing new is sent before 120 ticks after the last send.
    w.tick = 1005;
    a.tick(w);
    expect(calls.length).toBe(3);
    const got = a.take(w);
    expect(got.map((s) => s.squad)).toEqual([0]);
    expect(got[0]!.order.hold).toBe(0.25);

    w.tick = 1120;
    a.tick(w);
    expect(calls.length).toBe(6);
  });

  it('a request still in flight after the pause is answered once, without a second request', async () => {
    const { a, calls } = await connected();
    const w = world();
    a.tick(w);
    // Long pause, world time stands; the answer arrives before the timeout. Resume much later in wall time only.
    w.tick = 130;
    a.tick(w);
    expect(calls.length).toBe(3); // still in flight: no second request even past the period
    calls[2]!.resolve(answer());
    await flush();
    expect(a.take(w).map((s) => s.squad)).toEqual([2]);
  });

  it('a network error stops requests until the next level', async () => {
    const { a, calls, healthCalls } = await connected();
    const w = world();
    a.tick(w);
    calls[0]!.reject(new TypeError('Failed to fetch'));
    await flush();
    expect(a.status).toBe('noServer');
    expect(calls[1]!.signal.aborted).toBe(true); // the rest is dropped too
    calls[1]!.resolve(answer());
    await flush();
    expect(a.take(w)).toEqual([]);

    for (let t = 120; t < 1200; t += 120) {
      w.tick = t;
      a.tick(w);
    }
    expect(calls.length).toBe(3);
    expect(healthCalls()).toBe(1);

    a.startLevel(2); // one re-probe
    await flush();
    expect(healthCalls()).toBe(2);
    expect(a.status).toBe('connected');
    w.tick = 0;
    a.tick(w);
    expect(calls.length).toBe(6);

    a.startLevel(3); // connected: no probe
    expect(healthCalls()).toBe(2);
  });

  it('answers from a previous epoch are dropped', async () => {
    const entries: DecisionLogEntry[] = [];
    const { a, calls } = await connected((e) => entries.push(e));
    const w = world();
    a.tick(w);
    calls[0]!.resolve(answer());
    await flush();
    a.startLevel(2); // ready answer of epoch 1 is cleared
    expect(calls[1]!.signal.aborted).toBe(true);
    calls[1]!.resolve(answer());
    calls[2]!.reject(new TypeError('Failed to fetch')); // an old failure changes no status either
    await flush();
    expect(a.status).toBe('connected');
    expect(a.take(w)).toEqual([]);
    expect(entries).toEqual([]);

    // The period restarts with the level: the new epoch asks at once.
    a.tick(w);
    expect(calls.length).toBe(6);
  });

  it('a timeout aborts the request and frees the slot without a status change', async () => {
    const { a, calls, timers } = await connected();
    const w = world();
    const before = timers.delays().length;
    a.tick(w);
    expect(timers.count()).toBe(3);
    expect(timers.delays().slice(before)).toEqual([REQUEST_TIMEOUT_MS, REQUEST_TIMEOUT_MS, REQUEST_TIMEOUT_MS]);
    expect(REQUEST_TIMEOUT_MS).toBe(3000);
    timers.fireAll();
    expect(calls.every((c) => c.signal.aborted)).toBe(true);
    calls[0]!.reject(new DOMException('aborted', 'AbortError'));
    await flush();
    expect(a.status).toBe('connected');
    w.tick = 120;
    a.tick(w);
    expect(calls.length).toBe(6);
  });

  it('switching off mid-flight ignores the late answer', async () => {
    const entries: DecisionLogEntry[] = [];
    const { a, calls, timers } = await connected((e) => entries.push(e));
    const w = world();
    a.tick(w);
    calls[0]!.resolve(answer());
    await flush();
    a.enable(false);
    expect(a.status).toBe('off');
    expect(calls[1]!.signal.aborted).toBe(true);
    expect(timers.count()).toBe(0);
    calls[1]!.resolve(answer());
    calls[2]!.reject(new TypeError('Failed to fetch'));
    await flush();
    expect(a.status).toBe('off');
    expect(a.take(w)).toEqual([]);
    expect(entries).toEqual([]);
  });

  it('an HTTP error or a bad answer is dropped and the status stays connected', async () => {
    const { a, calls } = await connected();
    const w = world();
    a.tick(w);
    calls[0]!.reject(new HttpStatusError(500));
    calls[1]!.resolve({ nonsense: true });
    calls[2]!.resolve(answer());
    await flush();
    expect(a.status).toBe('connected');
    expect(a.take(w).map((s) => s.squad)).toEqual([2]);
    w.tick = 120;
    a.tick(w);
    expect(calls.length).toBe(6);
  });

  it('logs each answer handed to the game once, with the vanilla intent at send time', async () => {
    const entries: DecisionLogEntry[] = [];
    let clock = 1000;
    const { a, calls } = await connected((e) => entries.push(e), () => clock);
    const w = world();
    const g1 = w.enemies[1]!;
    g1.path = [
      { x: 3.5, y: 3.5 },
      { x: 4.5, y: 3.5 },
    ];
    w.tick = 10;
    a.tick(w);
    g1.state = 'search'; // changes after the send are not what the log shows
    g1.path = [];
    clock = 1042;
    calls[1]!.resolve(answer(0.6));
    calls[2]!.resolve(answer());
    await flush();
    expect(entries).toEqual([]); // logged when taken, not when the answer arrives

    w.tick = 20;
    expect(a.take(w).map((s) => s.squad)).toEqual([1, 2]);
    expect(entries.length).toBe(2);
    const e = entries[0]!;
    expect(e.tick).toBe(20);
    expect(e.squad).toBe(1);
    expect(e.latencyMs).toBe(42);
    expect(e.request).toBe(calls[1]!.req);
    expect(e.probs.order.hold).toBe(0.6);
    expect(e.chosen).toBeUndefined();
    expect(e.vanilla).toEqual([{ id: 1, state: 'chase', goal: { x: 4.5, y: 3.5 } }]);
    expect(entries[1]!.vanilla).toEqual([{ id: 2, state: 'chase' }]);
    a.take(w);
    expect(entries.length).toBe(2);
  });

  it('a denied permission stops before the health check; an unknown one does not', async () => {
    const denied = fakeClient({ permission: () => Promise.resolve('denied') });
    const a = new TacticsAdvisor(denied.client);
    a.enable(true);
    await flush();
    expect(a.status).toBe('denied');
    expect(denied.healthCalls()).toBe(0);

    const prompt = fakeClient({ permission: () => Promise.reject(new TypeError('unknown permission')) });
    const b = new TacticsAdvisor(prompt.client);
    b.enable(true);
    await flush();
    expect(b.status).toBe('connected');

    const down = fakeClient({ health: () => Promise.reject(new TypeError('Failed to fetch')) });
    const c = new TacticsAdvisor(down.client);
    c.enable(true);
    await flush();
    expect(c.status).toBe('noServer');
  });
  /** A client whose health() never settles on its own; the test can resolve it late. */
  function hungHealth(permission?: TacticsClient['permission']) {
    const signals: (AbortSignal | undefined)[] = [];
    const resolvers: ((v: boolean) => void)[] = [];
    const fake = fakeClient({
      health: (signal) => {
        signals.push(signal);
        return new Promise((r) => resolvers.push(r));
      },
      ...(permission ? { permission } : {}),
    });
    return { ...fake, signals, resolvers };
  }

  it('a hung health probe gives noServer after 3 s when permission is granted', async () => {
    const hung = hungHealth(() => Promise.resolve('granted'));
    const timers = fakeTimers();
    const a = new TacticsAdvisor(hung.client, undefined, timers);
    a.enable(true);
    await flush();
    expect(hung.healthCalls()).toBe(1);
    expect(timers.delays()).toEqual([HEALTH_TIMEOUT_MS]);
    expect(HEALTH_TIMEOUT_MS).toBe(3000);
    timers.advance(2999);
    expect(a.status).toBe('checking');
    timers.advance(1);
    expect(a.status).toBe('noServer');
    expect(hung.signals[0]!.aborted).toBe(true);
    hung.resolvers[0]!(true); // a late answer of the timed-out probe writes nothing
    await flush();
    expect(a.status).toBe('noServer');

    a.startLevel(2); // the next level probes again, as before
    await flush();
    expect(hung.healthCalls()).toBe(2);
    expect(a.status).toBe('checking');
  });

  it('the probe waits 30 s while the permission may still be prompted', async () => {
    for (const permission of [() => Promise.resolve('prompt' as const), undefined]) {
      const hung = hungHealth(permission);
      const timers = fakeTimers();
      const a = new TacticsAdvisor(hung.client, undefined, timers);
      a.enable(true);
      await flush();
      expect(timers.delays()).toEqual([HEALTH_PROMPT_TIMEOUT_MS]);
      expect(HEALTH_PROMPT_TIMEOUT_MS).toBe(30000);
      timers.advance(29999);
      expect(a.status).toBe('checking');
      expect(hung.signals[0]!.aborted).toBe(false);
      timers.advance(1);
      expect(a.status).toBe('noServer');
      expect(hung.signals[0]!.aborted).toBe(true);
    }
  });

  it('enable(false) aborts a pending health probe', async () => {
    const hung = hungHealth();
    const timers = fakeTimers();
    const a = new TacticsAdvisor(hung.client, undefined, timers);
    a.enable(true);
    await flush();
    a.enable(false);
    expect(hung.signals[0]!.aborted).toBe(true);
    expect(timers.count()).toBe(0);
    expect(a.status).toBe('off');
    hung.resolvers[0]!(true);
    await flush();
    expect(a.status).toBe('off');

    // enable(true) again also aborts the probe it replaces.
    a.enable(true);
    await flush();
    a.enable(true);
    expect(hung.signals[1]!.aborted).toBe(true);
    await flush();
    expect(timers.count()).toBe(1);
    hung.resolvers[1]!(true); // the replaced probe writes nothing
    await flush();
    expect(a.status).toBe('checking');
    hung.resolvers[2]!(true);
    await flush();
    expect(a.status).toBe('connected');
    expect(timers.count()).toBe(0); // settling clears the timer
  });
});
