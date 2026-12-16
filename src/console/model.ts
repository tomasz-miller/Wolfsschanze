import { ORDER_IDS } from '../sim/ai/tactics';
import type { OrderId } from '../sim/types';
import type { TacticsStatus } from '../tactics/client';
import type { DecisionOutcome } from '../tactics/outcome';
import { DEFAULT_PROMPT_ID } from '../tactics/prompts';
import type { RunResult, RunSummary, TelemetryMessage } from '../tactics/telemetry';

/** With no accepted message for longer than this (ms), the console shows "waiting for game". */
export const STALE_MS = 5000;
/** Decision cards kept, newest first. */
export const CARDS_MAX = 12;
/** Run summaries kept, oldest first, across sessions. */
export const RUNS_MAX = 50;

/** One squad decision as the console shows it. */
export interface DecisionCard {
  /** `decisionId(epoch, squad, tick)`, unique per page session. */
  decision: string;
  squad: number;
  prompt: string;
  /** `request.state.situation`: the text the model read. */
  situation: string;
  /** The valid order weights normalized to sum 1, in ORDER_IDS order, zero weights left out; [] when none is valid. */
  orders: { id: OrderId; p: number }[];
  /** Cautious, normal, reckless normalized to sum 1; [0, 1, 0] when the advice's triple is invalid. */
  aggression: [number, number, number];
  /** The order the sim drew. */
  chosen?: OrderId;
  latencyMs: number;
  /** Set when the decision's outcome arrives while the card is still kept. */
  outcome?: DecisionOutcome;
  /** The request as sent and the server's answer (null without one), for the raw view. */
  raw: { request: unknown; answer: unknown };
  /**
   * When the card was made or last replaced: the `now` given to `reduce` (wall-clock ms in the console page). `reduce`
   * always sets it; optional only so a card built by hand needs none.
   */
  at?: number;
  /** The sim tick of the decision (`entry.tick`); left out when the message has no finite one. */
  tick?: number;
}

/** What one prompt version did in the current session. */
export interface PromptStats {
  /** Decision messages whose id was not on a kept card. */
  decisions: number;
  /** Mean `score` of the outcomes; 0 with none. */
  meanScore: number;
  /** Sums over the outcomes. */
  dmgDealt: number;
  deaths: number;
  /** `endTick - firstContactTick` (ticks) of each lifetime, in arrival order. */
  lifetimes: number[];
  /** Outcomes counted and their score sum, for the mean. */
  outcomes: number;
  scoreSum: number;
}

export interface ConsoleState {
  /** The game page's session id; null before the first message. */
  session: string | null;
  status: TacticsStatus;
  arms: readonly string[];
  /** Newest first, at most CARDS_MAX. */
  cards: readonly DecisionCard[];
  board: {
    playerHealth: number;
    enemiesAlive: number;
    enemiesTotal: number;
    /** By prompt id; lifetimes without a prompt go under 'none'. */
    byPrompt: Readonly<Record<string, PromptStats>>;
  };
  /** Oldest first, at most RUNS_MAX; kept when a new session starts. */
  runs: readonly RunSummary[];
  /** Time (ms, the caller's clock; wall-clock in the console page) of the last accepted message; null before one. */
  lastMessageAt: number | null;
}

export function initialState(): ConsoleState {
  return {
    session: null,
    status: 'off',
    arms: [],
    cards: [],
    board: { playerHealth: 0, enemiesAlive: 0, enemiesTotal: 0, byPrompt: {} },
    runs: [],
    lastMessageAt: null,
  };
}

/** True before any message and once the last one is more than STALE_MS old ("waiting for game"). */
export function isStale(s: ConsoleState, now: number): boolean {
  return s.lastMessageAt === null || now - s.lastMessageAt > STALE_MS;
}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isWeight = (v: unknown): v is number => isNum(v) && v >= 0;
const isStr = (v: unknown): v is string => typeof v === 'string';

/** Every TacticsStatus and RunResult once; the Record types make a new value a compile error here. */
const STATUSES: Readonly<Record<TacticsStatus, true>> = { off: true, checking: true, connected: true, noServer: true, denied: true };
const RESULTS: Readonly<Record<RunResult, true>> = { died: true, complete: true, abandoned: true };
const isStatus = (v: unknown): v is TacticsStatus => isStr(v) && Object.hasOwn(STATUSES, v);
const isResult = (v: unknown): v is RunResult => isStr(v) && Object.hasOwn(RESULTS, v);
const isOrderId = (v: unknown): v is OrderId => isStr(v) && (ORDER_IDS as readonly string[]).includes(v);

/** A copy of the record's finite numbers only. */
const numbers = (r: Obj): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(r)) if (isNum(v)) out[k] = v;
  return out;
};

const emptyStats = (): PromptStats => ({
  decisions: 0,
  meanScore: 0,
  dmgDealt: 0,
  deaths: 0,
  lifetimes: [],
  outcomes: 0,
  scoreSum: 0,
});

/** A new board whose `byPrompt[key]` is `f` of the current entry (an empty one if absent). */
function withStats(s: ConsoleState, key: string, f: (p: PromptStats) => PromptStats): ConsoleState['board'] {
  const cur = Object.hasOwn(s.board.byPrompt, key) ? s.board.byPrompt[key]! : emptyStats();
  return { ...s.board, byPrompt: { ...s.board.byPrompt, [key]: f(cur) } };
}

function orders(order: unknown): DecisionCard['orders'] {
  if (!isObj(order)) return [];
  const valid = ORDER_IDS.flatMap((id) => {
    const w = Object.hasOwn(order, id) ? order[id] : undefined;
    return isWeight(w) && w > 0 ? [{ id, w }] : [];
  });
  const sum = valid.reduce((a, o) => a + o.w, 0);
  if (!(sum > 0 && Number.isFinite(sum))) return [];
  return valid.map(({ id, w }) => ({ id, p: w / sum }));
}

function aggression(a: unknown): [number, number, number] {
  if (!Array.isArray(a) || a.length !== 3 || !a.every(isWeight)) return [0, 1, 0];
  const [c, n, r] = a as [number, number, number];
  const sum = c + n + r;
  if (!(sum > 0 && Number.isFinite(sum))) return [0, 1, 0];
  return [c / sum, n / sum, r / sum];
}

/** The card for a decision entry; null when the entry lacks what a card needs. */
function card(entry: unknown, now: number): DecisionCard | null {
  if (!isObj(entry)) return null;
  const { decision, squad, latencyMs, request, probs } = entry;
  if (!isStr(decision) || !isNum(squad) || !isNum(latencyMs) || !isObj(request) || !isObj(probs)) return null;
  const state = request['state'];
  if (!isObj(state) || !isStr(state['situation'])) return null;
  const { chosen, prompt, answer, tick } = entry;
  return {
    decision,
    squad,
    prompt: isStr(prompt) ? prompt : DEFAULT_PROMPT_ID,
    situation: state['situation'],
    orders: orders(probs['order']),
    aggression: aggression(probs['aggression']),
    ...(isOrderId(chosen) ? { chosen } : {}),
    latencyMs,
    raw: { request, answer: answer === undefined ? null : answer },
    at: now,
    ...(isNum(tick) ? { tick } : {}),
  };
}

/**
 * A new id becomes the newest card and counts for its prompt; a kept id replaces its card in place (outcome kept, `at`
 * and `tick` from the new message).
 */
function applyDecision(s: ConsoleState, entry: unknown, now: number): ConsoleState | null {
  const c = card(entry, now);
  if (!c) return null;
  const at = s.cards.findIndex((k) => k.decision === c.decision);
  if (at >= 0) {
    const prev = s.cards[at]!;
    const next = prev.outcome ? { ...c, outcome: prev.outcome } : c;
    return { ...s, cards: s.cards.map((k, i) => (i === at ? next : k)) };
  }
  return {
    ...s,
    cards: [c, ...s.cards].slice(0, CARDS_MAX),
    board: withStats(s, c.prompt, (p) => ({ ...p, decisions: p.decisions + 1 })),
  };
}

/** Attaches to its card while that is kept and counts for its prompt either way. */
function applyOutcome(s: ConsoleState, o: unknown): ConsoleState | null {
  if (!isObj(o)) return null;
  const { decision, prompt, score, dmgDealt, deaths } = o;
  if (!isStr(decision) || !isStr(prompt) || !isNum(score) || !isNum(dmgDealt) || !isNum(deaths)) return null;
  const outcome = o as unknown as DecisionOutcome;
  const at = s.cards.findIndex((k) => k.decision === decision);
  const cards = at < 0 ? s.cards : s.cards.map((k, i) => (i === at ? { ...k, outcome } : k));
  const board = withStats(s, prompt, (p) => {
    const outcomes = p.outcomes + 1;
    const scoreSum = p.scoreSum + score;
    return { ...p, outcomes, scoreSum, meanScore: scoreSum / outcomes, dmgDealt: p.dmgDealt + dmgDealt, deaths: p.deaths + deaths };
  });
  return { ...s, cards, board };
}

function applyLifetime(s: ConsoleState, l: unknown): ConsoleState | null {
  if (!isObj(l)) return null;
  const { firstContactTick, endTick, prompt } = l;
  if (!isNum(firstContactTick) || !isNum(endTick)) return null;
  const ticks = endTick - firstContactTick;
  return { ...s, board: withStats(s, isStr(prompt) ? prompt : 'none', (p) => ({ ...p, lifetimes: [...p.lifetimes, ticks] })) };
}

function applyRun(s: ConsoleState, r: unknown): ConsoleState | null {
  if (!isObj(r)) return null;
  const { level, result, ticks, playerDamageTaken, damageByPrompt, decisionsByPrompt } = r;
  if (!isStr(level) || !isResult(result) || !isNum(ticks) || !isNum(playerDamageTaken)) return null;
  if (!isObj(damageByPrompt) || !isObj(decisionsByPrompt)) return null;
  const run: RunSummary = {
    level,
    result,
    ticks,
    playerDamageTaken,
    damageByPrompt: numbers(damageByPrompt),
    decisionsByPrompt: numbers(decisionsByPrompt),
  };
  return { ...s, runs: [...s.runs, run].slice(-RUNS_MAX) };
}

function applyStatus(s: ConsoleState, m: Obj): ConsoleState | null {
  const { status, arms, playerHealth, enemiesAlive, enemiesTotal } = m;
  if (!isStatus(status) || !Array.isArray(arms) || !arms.every(isStr)) return null;
  if (!isNum(playerHealth) || !isNum(enemiesAlive) || !isNum(enemiesTotal)) return null;
  return { ...s, status, arms: [...arms], board: { ...s.board, playerHealth, enemiesAlive, enemiesTotal } };
}

function apply(s: ConsoleState, m: Obj, now: number): ConsoleState | null {
  switch (m['type']) {
    case 'decision':
      return applyDecision(s, m['entry'], now);
    case 'outcome':
      return applyOutcome(s, m['outcome']);
    case 'lifetime':
      return applyLifetime(s, m['lifetime']);
    case 'run':
      return applyRun(s, m['run']);
    case 'status':
      return applyStatus(s, m);
    default:
      return null;
  }
}

/**
 * The state after one telemetry message received at `now` (ms). Pure: never mutates `s` or `m`, and never throws,
 * because `m` comes off a BroadcastChannel and is checked at runtime whatever its type says. A message that is not
 * version 1 with a string session and a known type, or that lacks the fields its type needs, returns `s` itself (no
 * `lastMessageAt` bump). A message from a session other than a non-null `s.session` returns `s` itself while that
 * session is live (`isStale` false: a message within STALE_MS); once it is stale, the new session takes over: cards,
 * board, status and arms are cleared (runs stay), then the message applies.
 */
export function reduce(s: ConsoleState, m: TelemetryMessage, now: number): ConsoleState {
  try {
    const msg: unknown = m;
    if (!isObj(msg) || msg['v'] !== 1 || !isStr(msg['session'])) return s;
    const session = msg['session'];
    let base = s;
    if (s.session !== null && s.session !== session) {
      // Another game tab on the channel: ignored while the current session is live, so an idle second tab cannot
      // wipe it; a reload's new session takes over once the old one has been silent for STALE_MS.
      if (!isStale(s, now)) return s;
      const { cards, board, status, arms } = initialState();
      base = { ...s, cards, board, status, arms };
    }
    const next = apply(base, msg, now);
    return next ? { ...next, session, lastMessageAt: now } : s;
  } catch {
    // A getter or proxy that throws: treat the message as malformed.
    return s;
  }
}
