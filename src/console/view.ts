import { ORDER_IDS } from '../sim/ai/tactics';
import type { OrderId } from '../sim/types';
import { HEALTH_WARN } from '../render/hud';
import type { TacticsStatus } from '../tactics/client';
import type { RunSummary } from '../tactics/telemetry';
import { COLORS, cssColor } from './colors';
import { isStale, type ConsoleState, type DecisionCard, type PromptStats } from './model';

/**
 * The console page as one HTML string (AI-PROMPT Task 6), pure so it can be tested in Node. Every string that came in
 * a telemetry message is escaped and every number goes through a finite guard ("–" otherwise): the state is checked by
 * `reduce`, but a card's `outcome` and `raw` are kept as received. Headers and big numbers are `<canvas data-pixel>`
 * placeholders that main.ts draws in the game's font (pixelText.ts); everything else is plain text.
 */

/** Sim ticks per second (DT = 1/60), for lifetimes and run lengths. */
const TICKS_PER_SEC = 60;
/** Runs listed under the board, newest first. */
const RUNS_SHOWN = 8;
/** Runs listed in the narrow layout's board strip, newest first. */
const RUNS_SHOWN_NARROW = 3;

/**
 * The console has two layouts: 'wide' for a full screen and 'narrow' for half of a split screen (the game on the other
 * half). A window up to LAYOUT_NARROW_MAX CSS px wide gets the narrow one: main.ts picks it with matchMedia and
 * console.css has the same number in its `@media (max-width: 1599px)` block (a test keeps the two in step).
 */
export type Layout = 'wide' | 'narrow';
export const LAYOUT_NARROW_MAX = 1599;
/** What an empty or stale console says (lowercase; the tests look for it). */
export const WAITING = 'waiting for game';

const ORDER_LABEL: Readonly<Record<OrderId, string>> = {
  hold: 'hold',
  push: 'push',
  flank: 'flank',
  ambush: 'ambush',
  fallBack: 'fall back',
  raiseAlarm: 'raise alarm',
};
const AGGRESSION_LABEL = ['cautious', 'normal', 'reckless'] as const;

const STATUS_LABEL: Readonly<Record<TacticsStatus, string>> = {
  off: 'AI off',
  checking: 'looking for AI',
  connected: 'AI connected',
  noServer: 'no AI server',
  denied: 'loopback blocked',
};
const STATUS_LAMP: Readonly<Record<TacticsStatus, number>> = {
  off: COLORS.muted,
  checking: COLORS.armA,
  connected: COLORS.inkBright,
  noServer: COLORS.warn,
  denied: COLORS.warn,
};

/** Pixel-text scales (CSS pixels per font pixel, always whole so the glyphs stay crisp) per layout. */
interface Scales {
  readonly title: number;
  readonly arm: number;
  readonly label: number;
  readonly big: number;
}
const SCALES: Readonly<Record<Layout, Scales>> = {
  wide: { title: 5, arm: 4, label: 4, big: 9 },
  narrow: { title: 4, arm: 3, label: 3, big: 6 },
};

const ESC: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** `s` safe as HTML text and as a double- or single-quoted attribute value. */
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ESC[ch]!);
}

/** Any value as escaped text: strings as they are, anything else through String() (never throws). */
function text(v: unknown): string {
  if (typeof v === 'string') return escapeHtml(v);
  try {
    return escapeHtml(String(v));
  } catch {
    return '–';
  }
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** A finite number with `digits` decimals, else "–". */
function num(v: unknown, digits = 0): string {
  return finite(v) ? (digits === 0 ? String(Math.round(v)) : v.toFixed(digits)) : '–';
}

/** A finite number with an explicit sign (typographic minus), else "–". */
function signed(v: unknown, digits = 0): string {
  if (!finite(v)) return '–';
  const s = num(Math.abs(v), digits);
  return Number(s) === 0 ? s : `${v > 0 ? '+' : '−'}${s}`;
}

/** A share 0..1 as a whole percentage, else "–". */
function pct(p: unknown): string {
  return finite(p) ? `${Math.round(p * 100)}%` : '–';
}

/** A share as a CSS width, clamped to 0..100%; 0 for a non-finite one. */
function width(p: unknown): string {
  return `${finite(p) ? Math.max(0, Math.min(1, p)) * 100 : 0}%`;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** A wall-clock time (ms since the epoch) as local `HH:MM:SS`, else "–". */
export function clockTime(at: unknown): string {
  if (!finite(at)) return '–';
  const d = new Date(at);
  const h = d.getHours();
  // A finite number outside the Date range gives an invalid date.
  return Number.isNaN(h) ? '–' : `${pad2(h)}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** A sim tick as game time `m:ss` (whole seconds, floored; minutes not wrapped at 60), else "–". */
export function gameTime(tick: unknown): string {
  if (!finite(tick) || tick < 0) return '–';
  const secs = Math.floor(tick / TICKS_PER_SEC);
  return `${Math.floor(secs / 60)}:${pad2(secs % 60)}`;
}

const mean = (xs: readonly unknown[]): number => {
  const f = xs.filter(finite);
  return f.length === 0 ? Number.NaN : f.reduce((a, b) => a + b, 0) / f.length;
};

/** Pixel text longer than this is cut to PX_MAX_CHARS - 3 characters plus "..." (arm names come from messages). */
export const PX_MAX_CHARS = 24;

/**
 * A placeholder main.ts fills with `s` in the game's font, `scale` CSS pixels per font pixel. `s` is cut to
 * PX_MAX_CHARS ("..." rather than "…": the game font has no ellipsis glyph).
 */
function px(full: string, scale: number, color: number, cls = ''): string {
  const s = full.length > PX_MAX_CHARS ? `${full.slice(0, PX_MAX_CHARS - 3)}...` : full;
  // The game font is ASCII only: draw the "–" of a missing number as a hyphen.
  const t = escapeHtml(s);
  const glyphs = escapeHtml(s.replace(/[\u2013\u2212]/g, '-'));
  return `<canvas class="px${cls ? ` ${cls}` : ''}" data-pixel="${glyphs}" data-scale="${scale}" data-color="${cssColor(color)}" role="img" aria-label="${t}"></canvas>`;
}

const style = (color: number): string => ` style="color: ${cssColor(color)}"`;

/** Arm A brass, arm B iron, any other prompt in the ink colour. */
function armColor(prompt: unknown, arms: readonly string[]): number {
  if (typeof prompt === 'string' && prompt === arms[0]) return COLORS.armA;
  if (typeof prompt === 'string' && prompt === arms[1]) return COLORS.armB;
  return COLORS.ink;
}

/** Nesting below this many levels prints as "…" (a hostile or broken message cannot recurse the printer deep). */
const RAW_MAX_DEPTH = 20;
/** The printed raw text is cut to this many characters, then RAW_TRUNCATED is appended. */
export const RAW_MAX_CHARS = 200_000;
const RAW_TRUNCATED = '\n... truncated';

/** What JSON.stringify leaves out of an object (and prints as null in an array). */
const skipped = (v: unknown): boolean => v === undefined || typeof v === 'function' || typeof v === 'symbol';

/** A JSON primitive's text, or null for objects and arrays. Non-finite numbers print as null, BigInts as "123n". */
function primitive(v: unknown): string | null {
  if (v === null || skipped(v)) return 'null';
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null';
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'bigint') return JSON.stringify(`${v}n`);
  return null;
}

/** Thrown inside printRaw once the output is long enough. */
class RawFull extends Error {}

/**
 * `v` printed like `JSON.stringify(v, null, 2)`, except that an array of primitives goes on one line (`[6.5, 14.5]`),
 * BigInts print as `"123n"`, a reference back to an enclosing object as `"[Circular]"` and anything nested deeper than
 * RAW_MAX_DEPTH as `…`. One pass over the value, stopped once the text passes RAW_MAX_CHARS (then cut there and
 * RAW_TRUNCATED appended), so the time is linear in what is printed. Not escaped; `toJSON` is honoured like in JSON.
 */
export function printRaw(v: unknown): string {
  const out: string[] = [];
  let length = 0;
  const emit = (s: string): void => {
    out.push(s);
    length += s.length;
    if (length > RAW_MAX_CHARS) throw new RawFull();
  };
  const ancestors = new WeakSet<object>();

  const print = (x: unknown, indent: string, depth: number): void => {
    if (x !== null && typeof x === 'object' && typeof (x as { toJSON?: unknown }).toJSON === 'function') {
      x = (x as { toJSON: () => unknown }).toJSON();
    }
    const p = primitive(x);
    if (p !== null) return emit(p);
    const o = x as object;
    if (ancestors.has(o)) return emit('"[Circular]"');
    if (depth >= RAW_MAX_DEPTH) return emit('…');
    const inner = `${indent}  `;
    ancestors.add(o);
    if (Array.isArray(o)) {
      // Array.from and the index loop visit holes too (as undefined, printed null like JSON).
      const prims = Array.from(o as unknown[], primitive);
      if (o.length === 0) emit('[]');
      else if (prims.every((p) => p !== null)) emit(`[${prims.join(', ')}]`);
      else {
        emit('[');
        for (let i = 0; i < o.length; i++) {
          emit(`${i === 0 ? '' : ','}\n${inner}`);
          print((o as unknown[])[i], inner, depth + 1);
        }
        emit(`\n${indent}]`);
      }
    } else {
      const entries = Object.entries(o).filter(([, e]) => !skipped(e));
      if (entries.length === 0) emit('{}');
      else {
        emit('{');
        entries.forEach(([k, e], i) => {
          emit(`${i === 0 ? '' : ','}\n${inner}${JSON.stringify(k)}: `);
          print(e, inner, depth + 1);
        });
        emit(`\n${indent}}`);
      }
    }
    ancestors.delete(o);
  };

  try {
    if (skipped(v)) return String(v);
    print(v, '', 0);
    return out.join('');
  } catch (e) {
    if (!(e instanceof RawFull)) throw e;
    return out.join('').slice(0, RAW_MAX_CHARS) + RAW_TRUNCATED;
  }
}

/** The raw value pretty-printed by printRaw and escaped; anything that throws while printing gives a note. */
function rawJson(v: unknown): string {
  try {
    return escapeHtml(printRaw(v));
  } catch {
    return '(cannot print this value)';
  }
}

function barRow(label: string, p: unknown, chosen: boolean): string {
  return (
    `<div class="bar-row${chosen ? ' chosen' : ''}">` +
    `<span class="bar-label">${escapeHtml(label)}</span>` +
    `<span class="bar"><span class="fill" style="width: ${width(p)}"></span></span>` +
    `<span class="pct">${pct(p)}</span></div>`
  );
}

function outcomeLine(o: unknown): string {
  if (typeof o !== 'object' || o === null) return '<div class="outcome pending">window open</div>';
  const r = o as Record<string, unknown>;
  const negative = finite(r['score']) && r['score'] < 0;
  const deaths = r['deaths'];
  const parts = [
    `<span class="dealt">+${num(r['dmgDealt'])} dmg</span>`,
    `<span class="lost">${finite(r['hpLost']) && r['hpLost'] > 0 ? '−' : ''}${num(r['hpLost'])} hp</span>`,
    `<span class="deaths${finite(deaths) && deaths > 0 ? ' warn' : ''}">${num(deaths)} ${deaths === 1 ? 'death' : 'deaths'}</span>`,
    ...(r['killedPlayer'] === true ? ['<span class="kill">killed player</span>'] : []),
    `<span class="score">score ${signed(r['score'])}</span>`,
    `<span class="reason">${text(r['reason'])}</span>`,
  ];
  return `<div class="outcome${negative ? ' negative' : ''}">${parts.join('')}</div>`;
}

function cardHtml(c: DecisionCard, arms: readonly string[], open: boolean): string {
  const byId = new Map<unknown, unknown>(Array.isArray(c.orders) ? c.orders.map((o) => [o?.id, o?.p]) : []);
  const orders = ORDER_IDS.map((id) => barRow(ORDER_LABEL[id], byId.get(id) ?? 0, c.chosen === id)).join('');
  const aggr = Array.isArray(c.aggression) ? c.aggression : [];
  const aggression = AGGRESSION_LABEL.map((label, i) => barRow(label, aggr[i], false)).join('');
  const raw = open
    ? `<pre class="raw"><span class="raw-head">request</span>\n${rawJson(c.raw?.request)}\n\n<span class="raw-head">answer</span>\n${rawJson(c.raw?.answer)}</pre>`
    : '';
  return (
    `<article class="card${open ? ' open' : ''}" data-id="${text(c.decision)}" title="click for the raw request and answer">` +
    `<div class="card-head"><span class="squad">squad ${num(c.squad)}</span>` +
    `<span class="prompt"${style(armColor(c.prompt, arms))}>${text(c.prompt)}</span>` +
    `<span class="chosen-order">${c.chosen ? escapeHtml(ORDER_LABEL[c.chosen] ?? String(c.chosen)) : 'no order drawn'}</span>` +
    `<span class="when">${clockTime(c.at)} · ${gameTime(c.tick)}</span>` +
    `<span class="latency">${num(c.latencyMs)} ms</span></div>` +
    `<p class="situation">${text(c.situation)}</p>` +
    `<div class="orders">${orders}</div>` +
    `<div class="aggression">${aggression}</div>` +
    outcomeLine(c.outcome) +
    raw +
    `</article>`
  );
}

function topBar(s: ConsoleState, stale: boolean, sc: Scales): string {
  const lamp = stale ? COLORS.muted : (STATUS_LAMP[s.status] ?? COLORS.muted);
  const label = stale ? WAITING : (STATUS_LABEL[s.status] ?? text(s.status));
  const arms = (Array.isArray(s.arms) ? s.arms : [])
    .slice(0, 2)
    .map((a, i) => px(`${i === 0 ? 'A' : 'B'} ${String(a)}`, sc.arm, i === 0 ? COLORS.armA : COLORS.armB))
    .join('');
  const latency = mean((Array.isArray(s.cards) ? s.cards : []).map((c) => c.latencyMs));
  return (
    `<header class="top">` +
    `<div class="title">${px('WOLFSSCHANZE', sc.title, COLORS.inkBright)}<span class="sep"></span>${px('TACTICAL AI', sc.title, COLORS.ink)}</div>` +
    `<div class="status"><span class="lamp${!stale && s.status === 'connected' ? ' on' : ''}" style="background: ${cssColor(lamp)}"></span><span class="status-text">${label}</span></div>` +
    `<div class="arms">${arms || '<span class="dim">no arms</span>'}</div>` +
    `<div class="avg-latency"><span class="dim">avg latency</span> <span class="num">${num(latency)}${finite(latency) ? ' ms' : ''}</span></div>` +
    `</header>`
  );
}

function stream(s: ConsoleState, stale: boolean, open: ReadonlySet<string>): string {
  const cards = Array.isArray(s.cards) ? s.cards : [];
  if (cards.length === 0) {
    return `<section class="stream"><div class="empty">${stale ? WAITING : 'no decisions yet'}</div></section>`;
  }
  return `<section class="stream">${cards.map((c) => cardHtml(c, s.arms, open.has(c.decision))).join('')}</section>`;
}

/** Arms first (A, B), then the other prompts by name, 'none' last. */
function promptOrder(byPrompt: Readonly<Record<string, PromptStats>>, arms: readonly string[]): string[] {
  const keys = Object.keys(byPrompt);
  const armKeys = arms.filter((a) => keys.includes(a));
  const rest = keys.filter((k) => !armKeys.includes(k) && k !== 'none').sort();
  return [...armKeys, ...rest, ...(keys.includes('none') ? ['none'] : [])];
}

function versionRow(id: string, p: PromptStats, arms: readonly string[]): string {
  const life = mean(Array.isArray(p.lifetimes) ? p.lifetimes : []) / TICKS_PER_SEC;
  const score = p.meanScore;
  const deaths = p.deaths;
  const color = id === 'none' ? COLORS.inkSecondary : armColor(id, arms);
  return (
    `<tr><th${style(color)}>${text(id)}</th>` +
    `<td>${num(p.decisions)}</td>` +
    `<td class="${finite(score) && score < 0 ? 'warn' : ''}">${signed(score, 1)}</td>` +
    `<td>${num(p.dmgDealt)}</td>` +
    `<td class="${finite(deaths) && deaths > 0 ? 'warn' : ''}">${num(deaths)}</td>` +
    `<td>${num(life, 1)}${finite(life) ? ' s' : ''}</td></tr>`
  );
}

function byPromptList(r: Readonly<Record<string, unknown>> | undefined): string {
  if (typeof r !== 'object' || r === null) return '–';
  const parts = Object.entries(r).map(([k, v]) => `${text(k)} ${num(v)}`);
  return parts.length ? parts.join(' · ') : '–';
}

function runItem(r: RunSummary): string {
  const result = r.result === 'died' ? 'warn' : r.result === 'complete' ? 'good' : 'dim';
  const secs = finite(r.ticks) ? r.ticks / TICKS_PER_SEC : Number.NaN;
  return (
    `<li><div class="run-head"><span class="level">${text(r.level)}</span>` +
    `<span class="result ${result}">${text(r.result)}</span>` +
    `<span class="num">${num(secs, 1)}${finite(secs) ? ' s' : ''}</span>` +
    `<span class="num lost">−${num(r.playerDamageTaken)} hp</span></div>` +
    `<div class="run-detail"><span class="dim">dmg</span> ${byPromptList(r.damageByPrompt)}` +
    `<span class="dim gap">decisions</span> ${byPromptList(r.decisionsByPrompt)}</div></li>`
  );
}

/** One run on one line for the narrow board strip: level, result, time, health lost and damage by prompt (arms first). */
function runLine(r: RunSummary, arms: readonly string[]): string {
  const result = r.result === 'died' ? 'warn' : r.result === 'complete' ? 'good' : 'dim';
  const secs = finite(r.ticks) ? r.ticks / TICKS_PER_SEC : Number.NaN;
  return (
    `<li class="run-head"><span class="level">${text(r.level)}</span>` +
    `<span class="result ${result}">${text(r.result)}</span>` +
    `<span class="num">${num(secs, 1)}${finite(secs) ? ' s' : ''}</span>` +
    `<span class="num lost">−${num(r.playerDamageTaken)} hp</span>` +
    `<span class="run-dmg"><span class="dim">dmg</span> ${byPromptList(armsFirst(r.damageByPrompt, arms))}</span></li>`
  );
}

/** `r` with its keys in promptOrder (arms, others, 'none'), so a line cut short loses 'none' first. */
function armsFirst(r: Readonly<Record<string, unknown>> | undefined, arms: readonly string[]): Record<string, unknown> | undefined {
  if (typeof r !== 'object' || r === null) return undefined;
  const keys = Object.keys(r);
  const first = arms.filter((a) => keys.includes(a));
  const rest = keys.filter((k) => !first.includes(k) && k !== 'none').sort();
  return Object.fromEntries([...first, ...rest, ...(keys.includes('none') ? ['none'] : [])].map((k) => [k, r[k]]));
}

/**
 * HP, enemies, the versions table and the last runs: a column beside the stream in the wide layout, a compact strip
 * above it in the narrow one (labels beside the big numbers, no VERSIONS heading, RUNS_SHOWN_NARROW one-line runs).
 */
function board(s: ConsoleState, layout: Layout): string {
  const b = s.board;
  const sc = SCALES[layout];
  // Before the first message the board's zeros mean nothing, and a status with no enemies comes from a game without a
  // session (its menus send zeros): show dashes, never a red 0 HP.
  const none = s.session === null || b.enemiesTotal === 0;
  const hp = none ? Number.NaN : b.playerHealth;
  const hpColor = none ? COLORS.inkSecondary : finite(hp) && Math.round(hp) < HEALTH_WARN ? COLORS.warn : COLORS.inkBright;
  const alive = none ? Number.NaN : b.enemiesAlive;
  const total = none ? Number.NaN : b.enemiesTotal;
  const order = promptOrder(b.byPrompt, s.arms);
  const rows = order.map((id) => versionRow(id, b.byPrompt[id]!, s.arms)).join('');
  const narrow = layout === 'narrow';
  const runs = (Array.isArray(s.runs) ? s.runs : []).slice(narrow ? -RUNS_SHOWN_NARROW : -RUNS_SHOWN).reverse();
  return (
    `<section class="board">` +
    `<div class="bigs">` +
    `<div class="big">${px('HP', sc.label, COLORS.inkSecondary)}${px(num(hp), sc.big, hpColor)}</div>` +
    `<div class="big">${px('ENEMIES', sc.label, COLORS.inkSecondary)}${px(`${num(alive)}/${num(total)}`, sc.big, none ? COLORS.inkSecondary : COLORS.inkBright)}</div>` +
    `</div>` +
    (narrow ? '' : `<h2>${px('VERSIONS', sc.label, COLORS.ink)}</h2>`) +
    (rows
      ? `<table class="versions"><thead><tr><th></th><th>decisions</th><th>score</th><th>dmg</th><th>deaths</th><th>life</th></tr></thead><tbody>${rows}</tbody></table>`
      : narrow
        ? ''
        : '<p class="dim">no decisions yet</p>') +
    `<h2>${px('RUNS', sc.label, COLORS.ink)}</h2>` +
    (runs.length
      ? `<ol class="runs">${runs.map((r) => (narrow ? runLine(r, s.arms) : runItem(r))).join('')}</ol>`
      : '<p class="dim">no finished run yet</p>') +
    `</section>`
  );
}

/**
 * The whole console for `state` at `now` (ms, the clock `reduce` was given). `open` holds the decision ids whose card
 * shows its raw request and answer (main.ts keeps it across renders). Stale (`isStale`) or empty, it says "waiting
 * for game". `layout` 'narrow' (a window up to LAYOUT_NARROW_MAX wide) marks the root `narrow`, uses the smaller pixel
 * scales and puts the board strip before the stream; the cards are the same in both. A card's head shows when it
 * arrived (local wall-clock time) and the game time of its tick, so cards can be put in order when read later.
 */
export function renderHtml(
  state: ConsoleState,
  now: number,
  open: ReadonlySet<string> = new Set(),
  layout: Layout = 'wide',
): string {
  const stale = isStale(state, now);
  const narrow = layout === 'narrow';
  const cards = stream(state, stale, open);
  return (
    `<div class="console${narrow ? ' narrow' : ''}${stale ? ' stale' : ''}">` +
    topBar(state, stale, SCALES[layout]) +
    `<main>${narrow ? board(state, layout) + cards : cards + board(state, layout)}</main>` +
    `</div>`
  );
}
