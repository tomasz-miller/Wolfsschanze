import { squadOf, squads } from '../sim/ai/tactics';
import type { OrderId, SquadAdvice, World } from '../sim/types';
import { parseAnswer } from './answer';
import { HttpStatusError, type LoopbackPermission, type TacticsClient, type TacticsStatus } from './client';
import type { PromptAssigner } from './ab';
import type { DecisionLogEntry } from './log';
import { DEFAULT_PROMPT_ID, PROMPTS, type PromptVersion } from './prompts';
import { buildRequest, feasibleOrders, inContact, type DecisionRequest } from './state';

/**
 * A squad asks again at the earliest this many sim ticks after its previous request (2 s). A minimum gap only: with
 * one request in flight across all squads (R18), a squad may wait longer for its turn.
 */
export const REQUEST_PERIOD_TICKS = 120;
/** An answer to a request sent more than this many sim ticks before `take` is dropped (4 s). */
export const ANSWER_MAX_AGE_TICKS = 240;
/** A request not answered within this much wall time is aborted. */
export const REQUEST_TIMEOUT_MS = 3000;
/** A health check not answered within this much wall time gives 'noServer', when the loopback permission is granted. */
export const HEALTH_TIMEOUT_MS = 3000;
/** The same while the permission is 'prompt' or unknown: a Local Network Access prompt may hold the fetch meanwhile. */
export const HEALTH_PROMPT_TIMEOUT_MS = 30000;

/** Wall-clock hooks, injectable for tests. Latency and timeouts are the only things measured in wall time. */
export interface AdvisorClock {
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

interface Flight {
  squad: number;
  epoch: number;
  sentTick: number;
  sentAt: number;
  /** Id of the prompt version `request` was built with. */
  prompt: string;
  request: DecisionRequest;
  vanilla: DecisionLogEntry['vanilla'];
  controller: AbortController;
  timer: unknown;
}

interface HealthProbe {
  controller: AbortController;
  timer: unknown;
}

interface Ready {
  advice: SquadAdvice;
  /** The server's JSON as the client resolved it, before parseAnswer. */
  answer: unknown;
  flight: Flight;
  latencyMs: number;
}

/** The boss and his dogs never join a squad (as in sim/ai/tactics.ts). */
const inSquads = (e: World['enemies'][number]): boolean => e.kind !== 'boss' && e.owner === undefined;

/** What the plain FSM is doing for each living member of `squad`, in id order. */
function vanillaOf(world: World, squad: number): DecisionLogEntry['vanilla'] {
  return world.enemies
    .filter((e) => inSquads(e) && e.state !== 'dead' && squadOf(world, e) === squad)
    .sort((a, b) => a.id - b.id)
    .map((e) => {
      const last = e.path[e.path.length - 1];
      return last ? { id: e.id, state: e.state, goal: { x: last.x, y: last.y } } : { id: e.id, state: e.state };
    });
}

/**
 * `advice` with its order weights cut down to the orders its squad can carry out in `world` now (feasibleOrders,
 * AI-PROMPT Task 6b): the world may have changed since the request was sent. Null when no feasible order keeps a
 * positive finite weight, so the advice is dropped like an invalid answer (applyAdvice would draw nothing from it).
 * Returns `advice` itself when nothing was cut.
 */
function feasibleAdvice(world: World, advice: SquadAdvice): SquadAdvice | null {
  const order: Partial<Record<OrderId, number>> = {};
  for (const id of feasibleOrders(world, advice.squad)) if (Object.hasOwn(advice.order, id)) order[id] = advice.order[id];
  const weights = Object.values(order);
  if (!weights.some((v) => Number.isFinite(v) && v > 0)) return null;
  return weights.length === Object.keys(advice.order).length ? advice : { ...advice, order };
}

/**
 * Decides when squads ask the decision server and hands ready advice to the game (Task 5). Outside the sim: it reads
 * the world but never changes it. At most one request is in flight across all squads (R18): the server decides one at
 * a time, so parallel requests would only queue there and pass its deadline. Scheduling is in sim ticks, so a paused
 * game (no `tick`/`take` calls, `world.tick` standing) never stacks requests. Every async continuation checks that its
 * flight (or probe) is still the current one before writing anything, so answers after `enable(false)`, `startLevel`
 * or their own timeout are ignored.
 */
export class TacticsAdvisor {
  status: TacticsStatus = 'off';

  private enabled = false;
  private epoch = 0;
  /** Bumped by every probe start and by enable(false); a probe result for an older value is ignored. */
  private probe = 0;
  /** The health check in flight, if any; aborted by enable() and by a startLevel re-probe. */
  private healthProbe: HealthProbe | undefined;
  /** The one request in flight, for any squad (R18). */
  private flight: Flight | undefined;
  /** Sim tick of each squad's latest request in this epoch. */
  private readonly lastSent = new Map<number, number>();
  private readonly ready = new Map<number, Ready>();
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(
    private readonly client: TacticsClient,
    private readonly log?: (e: DecisionLogEntry) => void,
    clock: AdvisorClock = {},
    /** Picks each squad's prompt version; without one every request uses DEFAULT_PROMPT_ID. */
    private readonly assigner?: PromptAssigner,
    /** The versions an assigned id is looked up in; an id not in it falls back to DEFAULT_PROMPT_ID. */
    private readonly prompts: Readonly<Record<string, PromptVersion>> = PROMPTS,
  ) {
    this.now = clock.now ?? (() => performance.now());
    this.setTimer = clock.setTimer ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
    this.clearTimer = clock.clearTimer ?? ((h) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  /** On: drop everything, then one permission check and one health check. Off: abort and drop everything. */
  enable(on: boolean): void {
    this.reset();
    this.stopProbe();
    this.enabled = on;
    this.probe++;
    if (on) void this.check();
    else this.status = 'off';
  }

  /**
   * A new level (or restart): drops requests, answers and periods of the previous epoch and the squads' prompt
   * assignment; re-probes after a failure.
   */
  startLevel(epoch: number): void {
    this.epoch = epoch;
    this.reset();
    this.assigner?.startLevel();
    if (this.enabled && this.status === 'noServer') {
      this.stopProbe();
      this.probe++;
      void this.check();
    }
  }

  /**
   * After a sim step, while no request is in flight: asks for one squad in a fight and in contact with the player
   * (inContact, AI-PROMPT Task 6c) whose period has passed. A squad not asked in this epoch goes first (lowest id),
   * otherwise the one with the oldest `lastSent` (ties to the lower id).
   */
  tick(world: World): void {
    if (!this.enabled || this.status !== 'connected' || this.flight) return;
    const last = (squad: number): number => this.lastSent.get(squad) ?? -Infinity;
    const due = squads(world)
      .filter((squad) => world.tick - last(squad) >= REQUEST_PERIOD_TICKS && inContact(world, squad))
      .sort((a, b) => last(a) - last(b) || a - b);
    for (const squad of due) {
      // A squad without a living member is skipped before it gets a prompt, so it never takes an A/B slot.
      if (!world.enemies.some((e) => inSquads(e) && e.state !== 'dead' && squadOf(world, e) === squad)) continue;
      const prompt = this.promptFor(squad);
      this.send(world, squad, prompt.id, buildRequest(world, squad, prompt));
      return;
    }
  }

  /** The squad's assigned prompt version, or the default one without an assigner or for an id not in `prompts`. */
  private promptFor(squad: number): PromptVersion {
    const id = this.assigner?.versionFor(squad) ?? DEFAULT_PROMPT_ID;
    if (Object.hasOwn(this.prompts, id)) return this.prompts[id]!;
    return Object.hasOwn(this.prompts, DEFAULT_PROMPT_ID) ? this.prompts[DEFAULT_PROMPT_ID]! : PROMPTS.v1;
  }

  /**
   * Ready advice not older than ANSWER_MAX_AGE_TICKS, one per squad, ascending squad id; stale ones are dropped, and so
   * is advice for a squad no longer in contact with the player (inContact, AI-PROMPT Task 6c), not logged. Order
   * weights are filtered by feasibleOrders against `world` (feasibleAdvice); advice with nothing left is dropped and
   * not logged. The log gets the filtered weights and the server's raw answer.
   */
  take(world: World): SquadAdvice[] {
    const out: SquadAdvice[] = [];
    for (const squad of [...this.ready.keys()].sort((a, b) => a - b)) {
      const r = this.ready.get(squad)!;
      this.ready.delete(squad);
      if (world.tick - r.flight.sentTick > ANSWER_MAX_AGE_TICKS) continue;
      if (!inContact(world, squad)) continue;
      const advice = feasibleAdvice(world, r.advice);
      if (!advice) continue;
      out.push(advice);
      this.log?.({
        tick: world.tick,
        squad,
        latencyMs: r.latencyMs,
        request: r.flight.request,
        probs: advice,
        prompt: r.flight.prompt,
        answer: r.answer,
        vanilla: r.flight.vanilla,
      });
    }
    return out;
  }

  private send(world: World, squad: number, prompt: string, request: DecisionRequest): void {
    const controller = new AbortController();
    const flight: Flight = {
      squad,
      epoch: this.epoch,
      sentTick: world.tick,
      sentAt: this.now(),
      prompt,
      request,
      vanilla: vanillaOf(world, squad),
      controller,
      timer: undefined,
    };
    this.flight = flight;
    this.lastSent.set(squad, world.tick);
    flight.timer = this.setTimer(() => {
      // Timeout: free the slot first, so the abort's rejection finds a stale flight and writes nothing.
      if (this.flight === flight) this.drop(flight);
    }, REQUEST_TIMEOUT_MS);

    let answer: Promise<unknown>;
    try {
      answer = this.client.decide(request, controller.signal);
    } catch (err) {
      answer = Promise.reject(err);
    }
    answer.then(
      (json) => this.settled(flight, json),
      (err: unknown) => this.failed(flight, err),
    );
  }

  /** True while `flight` is still the request in flight; settles it (slot and timer freed) if so. */
  private claim(flight: Flight): boolean {
    if (!this.enabled || flight.epoch !== this.epoch || this.flight !== flight) return false;
    this.flight = undefined;
    this.clearTimer(flight.timer);
    return true;
  }

  private settled(flight: Flight, json: unknown): void {
    if (!this.claim(flight)) return;
    const advice = parseAnswer(json, flight.squad);
    if (!advice) return;
    this.ready.set(flight.squad, { advice, answer: json, flight, latencyMs: this.now() - flight.sentAt });
  }

  private failed(flight: Flight, err: unknown): void {
    if (!this.claim(flight)) return;
    if (err instanceof HttpStatusError || flight.controller.signal.aborted) return;
    if (err instanceof Error && err.name === 'AbortError') return;
    // A network failure: the server is gone. Stop asking until the next level or enable(true) (P3). The claim above
    // has freed the only slot, so there is nothing else to abort.
    this.status = 'noServer';
  }

  /** Frees the slot, stops the flight's timer and aborts its fetch. */
  private drop(flight: Flight): void {
    this.flight = undefined;
    this.clearTimer(flight.timer);
    flight.controller.abort();
  }

  private reset(): void {
    if (this.flight) this.drop(this.flight);
    this.ready.clear();
    this.lastSent.clear();
  }

  /** Aborts the health check in flight and stops its timer. */
  private stopProbe(): void {
    const h = this.healthProbe;
    if (!h) return;
    this.healthProbe = undefined;
    this.clearTimer(h.timer);
    h.controller.abort();
  }

  private async check(): Promise<void> {
    const probe = this.probe;
    this.status = 'checking';
    let perm: LoopbackPermission = 'unknown';
    try {
      perm = (await this.client.permission?.()) ?? 'unknown';
    } catch {
      perm = 'unknown';
    }
    if (probe !== this.probe) return;
    if (perm === 'denied') {
      this.status = 'denied';
      return;
    }
    const h: HealthProbe = { controller: new AbortController(), timer: undefined };
    h.timer = this.setTimer(
      () => {
        // Timeout: forget the probe first, so the abort's rejection below writes nothing.
        if (this.healthProbe !== h) return;
        this.healthProbe = undefined;
        h.controller.abort();
        if (probe === this.probe) this.status = 'noServer';
      },
      perm === 'granted' ? HEALTH_TIMEOUT_MS : HEALTH_PROMPT_TIMEOUT_MS,
    );
    this.healthProbe = h;
    let ok = false;
    try {
      ok = (await this.client.health(h.controller.signal)) === true;
    } catch {
      ok = false;
    }
    if (this.healthProbe === h) {
      this.healthProbe = undefined;
      this.clearTimer(h.timer);
    }
    if (probe !== this.probe || h.controller.signal.aborted) return;
    this.status = ok ? 'connected' : 'noServer';
  }
}
