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

/** Pixel-text scales (CSS pixels per font pixel). */
const PX_TITLE = 5;
const PX_ARM = 4;
const PX_LABEL = 4;
const PX_BIG = 9;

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

const mean = (xs: readonly unknown[]): number => {
  const f = xs.filter(finite);
  return f.length === 0 ? Number.NaN : f.reduce((a, b) => a + b, 0) / f.length;
};

/** A placeholder main.ts fills with `s` in the game's font, `scale` CSS pixels per font pixel. */
function px(s: string, scale: number, color: number, cls = ''): string {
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

/**
 * An array of primitives that JSON.stringify spread over lines, one element per line. A JSON string never holds a raw
 * newline and no line may hold a bracket or brace, so this never matches inside a string or around an object.
 */
const PRIMITIVE_ARRAY = /\[((?:\n *[^\n[\]{}]+)+)\n *\]/g;

/** A pretty-printed JSON copy of `v` (short arrays on one line), escaped; BigInts as text, the unprintable as a note. */
function rawJson(v: unknown): string {
  try {
    const s = JSON.stringify(v, (_k, x: unknown) => (typeof x === 'bigint' ? `${x}n` : x), 2);
    if (s === undefined) return text(String(v));
    const compact = s.replace(PRIMITIVE_ARRAY, (_m, inner: string) =>
      `[${inner
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .join(' ')}]`,
    );
    return text(compact);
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
    `<span class="latency">${num(c.latencyMs)} ms</span></div>` +
    `<p class="situation">${text(c.situation)}</p>` +
    `<div class="orders">${orders}</div>` +
    `<div class="aggression">${aggression}</div>` +
    outcomeLine(c.outcome) +
    raw +
    `</article>`
  );
}

function topBar(s: ConsoleState, stale: boolean): string {
  const lamp = stale ? COLORS.muted : (STATUS_LAMP[s.status] ?? COLORS.muted);
  const label = stale ? WAITING : (STATUS_LABEL[s.status] ?? text(s.status));
  const arms = (Array.isArray(s.arms) ? s.arms : [])
    .slice(0, 2)
    .map((a, i) => px(`${i === 0 ? 'A' : 'B'} ${String(a)}`, PX_ARM, i === 0 ? COLORS.armA : COLORS.armB))
    .join('');
  const latency = mean((Array.isArray(s.cards) ? s.cards : []).map((c) => c.latencyMs));
  return (
    `<header class="top">` +
    `<div class="title">${px('WOLFSSCHANZE', PX_TITLE, COLORS.inkBright)}<span class="sep"></span>${px('TACTICAL AI', PX_TITLE, COLORS.ink)}</div>` +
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
  const color = id === 'none' ? COLORS.inkDim : armColor(id, arms);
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

function board(s: ConsoleState): string {
  const b = s.board;
  // Before the first message the board's zeros mean nothing: show dashes.
  const none = s.session === null;
  const hp = none ? Number.NaN : b.playerHealth;
  const hpColor = none ? COLORS.inkDim : finite(hp) && Math.round(hp) < HEALTH_WARN ? COLORS.warn : COLORS.inkBright;
  const alive = none ? Number.NaN : b.enemiesAlive;
  const total = none ? Number.NaN : b.enemiesTotal;
  const order = promptOrder(b.byPrompt, s.arms);
  const rows = order.map((id) => versionRow(id, b.byPrompt[id]!, s.arms)).join('');
  const runs = (Array.isArray(s.runs) ? s.runs : []).slice(-RUNS_SHOWN).reverse();
  return (
    `<section class="board">` +
    `<div class="bigs">` +
    `<div class="big">${px('HP', PX_LABEL, COLORS.inkDim)}${px(num(hp), PX_BIG, hpColor)}</div>` +
    `<div class="big">${px('ENEMIES', PX_LABEL, COLORS.inkDim)}${px(`${num(alive)}/${num(total)}`, PX_BIG, none ? COLORS.inkDim : COLORS.inkBright)}</div>` +
    `</div>` +
    `<h2>${px('VERSIONS', PX_LABEL, COLORS.ink)}</h2>` +
    (rows
      ? `<table class="versions"><thead><tr><th></th><th>decisions</th><th>score</th><th>dmg</th><th>deaths</th><th>life</th></tr></thead><tbody>${rows}</tbody></table>`
      : '<p class="dim">no decisions yet</p>') +
    `<h2>${px('RUNS', PX_LABEL, COLORS.ink)}</h2>` +
    (runs.length ? `<ol class="runs">${runs.map(runItem).join('')}</ol>` : '<p class="dim">no finished run yet</p>') +
    `</section>`
  );
}

/**
 * The whole console for `state` at `now` (ms, the clock `reduce` was given). `open` holds the decision ids whose card
 * shows its raw request and answer (main.ts keeps it across renders). Stale (`isStale`) or empty, it says "waiting
 * for game".
 */
export function renderHtml(state: ConsoleState, now: number, open: ReadonlySet<string> = new Set()): string {
  const stale = isStale(state, now);
  return (
    `<div class="console${stale ? ' stale' : ''}">` +
    topBar(state, stale) +
    `<main>${stream(state, stale, open)}${board(state)}</main>` +
    `</div>`
  );
}
