import type { TelemetryMessage } from '../tactics/telemetry';
import { cssVars } from './colors';
import { DEMO_MESSAGES, demoArrivals } from './demo';
import { initialState, isStale, reduce, type ConsoleState } from './model';
import { drawPixelCanvases } from './pixelText';
import { LAYOUT_NARROW_MAX, renderHtml } from './view';

/**
 * The tactical AI console (console.html, dev only): a second window that shows the decisions of a `?dev` game live.
 * It listens on the BroadcastChannel the game's dev telemetry posts to (game.ts), folds every message into the state
 * with `reduce` and redraws the page at most 4 times a second, only when the state or its stale flag changed and the
 * page's HTML with it.
 * `?demo` plays DEMO_MESSAGES instead (no game, no channel), as if they had arrived over the last minute, and repeats
 * the last status every second, so it never goes stale. A click on a decision card shows or hides its raw request and answer.
 * A window up to LAYOUT_NARROW_MAX wide (half of a split screen) gets the narrow layout; crossing that width redraws.
 */

/** The channel game.ts posts dev telemetry to. */
const CHANNEL = 'wolfsschanze-tactics';
/** How often the page checks for a new state or a change of the stale flag (4 Hz). */
const CHECK_MS = 250;
/** How often `?demo` repeats its last status message. */
const DEMO_STATUS_MS = 1000;

const root = document.getElementById('console');
if (!root) throw new Error('console.html has no #console element');
const el: HTMLElement = root;

for (const [k, v] of Object.entries(cssVars())) document.documentElement.style.setProperty(k, v);

let state: ConsoleState = initialState();
/** Decision ids whose card is open; kept across renders, pruned to the kept cards. */
const open = new Set<string>();
let drawnState: ConsoleState | null = null;
let drawnStale: boolean | null = null;
/** The HTML last written to the page. */
let lastHtml: string | null = null;

/** Wall-clock ms: the cards show it as their arrival time, and `isStale` only needs differences. */
const now = (): number => Date.now();

/** Matches while the window is narrow enough for the narrow layout (the same query as console.css). */
const narrowQuery = window.matchMedia(`(max-width: ${LAYOUT_NARROW_MAX}px)`);

function receive(m: unknown, at = now()): void {
  state = reduce(state, m as TelemetryMessage, at);
}

/** True while the user has text selected inside a raw request/answer view. */
function selectingRaw(): boolean {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return false;
  const node = sel.getRangeAt(0).commonAncestorContainer;
  const elem = node instanceof Element ? node : node.parentElement;
  return elem?.closest('pre.raw') != null && el.contains(elem);
}

/** The card (`[data-id]`) in `stream` with this decision id, compared as a string (no selector escaping needed). */
function cardById(stream: HTMLElement, id: string): HTMLElement | null {
  for (const c of stream.querySelectorAll<HTMLElement>('.card[data-id]')) if (c.dataset['id'] === id) return c;
  return null;
}

/** The first card whose bottom is below the top of the scrolled stream, with its top's offset from the stream's top. */
function firstVisibleCard(stream: HTMLElement): { id: string; offset: number } | null {
  const top = stream.getBoundingClientRect().top;
  for (const c of stream.querySelectorAll<HTMLElement>('.card[data-id]')) {
    const r = c.getBoundingClientRect();
    const id = c.dataset['id'];
    if (r.bottom > top && id !== undefined) return { id, offset: r.top - top };
  }
  return null;
}

/**
 * Replaces the page with `html`, keeping what the viewer was looking at: the board's scroll, the scroll of every open
 * raw view (by its card's id) and, once the stream is scrolled down, its first visible card at the same height (newest
 * cards are prepended, so restoring scrollTop alone would shift what is being read). At the top the stream stays at
 * the top, so new cards show.
 */
function rebuild(html: string): void {
  const stream = el.querySelector<HTMLElement>('.stream');
  const streamTop = stream?.scrollTop ?? 0;
  const anchor = stream && streamTop > 0 ? firstVisibleCard(stream) : null;
  const boardTop = el.querySelector<HTMLElement>('.board')?.scrollTop ?? 0;
  const raws = new Map<string, [number, number]>();
  for (const pre of el.querySelectorAll<HTMLElement>('.card pre.raw')) {
    const id = pre.closest<HTMLElement>('[data-id]')?.dataset['id'];
    if (id !== undefined) raws.set(id, [pre.scrollTop, pre.scrollLeft]);
  }

  el.innerHTML = html;
  lastHtml = html;
  // Canvases are 300x150 until drawn: draw them before any scroll position is restored or measured.
  drawPixelCanvases(el);

  for (const pre of el.querySelectorAll<HTMLElement>('.card pre.raw')) {
    const id = pre.closest<HTMLElement>('[data-id]')?.dataset['id'];
    const at = id === undefined ? undefined : raws.get(id);
    if (at) [pre.scrollTop, pre.scrollLeft] = at;
  }
  const board = el.querySelector<HTMLElement>('.board');
  if (board) board.scrollTop = boardTop;
  const next = el.querySelector<HTMLElement>('.stream');
  if (next) {
    next.scrollTop = streamTop;
    const card = anchor ? cardById(next, anchor.id) : null;
    if (anchor && card) {
      next.scrollTop += card.getBoundingClientRect().top - next.getBoundingClientRect().top - anchor.offset;
    }
  }
}

/**
 * Rebuilds the page if the state or the stale flag changed since the last render (or always with `force`), and only
 * if the HTML differs from what is on the page: a status message every second makes a new state but mostly the same
 * page. Errors are logged, never thrown, so the 4 Hz check keeps running.
 */
function render(force = false): void {
  try {
    const t = now();
    const stale = isStale(state, t);
    if (!force && state === drawnState && stale === drawnStale) return;
    // A rebuild would drop a text selection in a raw view: wait until it is gone.
    if (!force && selectingRaw()) return;
    // Recorded first, so a state that fails to render is logged once, not 4 times a second.
    drawnState = state;
    drawnStale = stale;
    for (const id of open) if (!state.cards.some((c) => c.decision === id)) open.delete(id);
    const html = renderHtml(state, t, open, narrowQuery.matches ? 'narrow' : 'wide');
    if (html !== lastHtml) rebuild(html);
  } catch (e) {
    console.error('console: render failed', e);
  }
}

el.addEventListener('click', (e) => {
  const target = e.target;
  if (!(target instanceof Element)) return;
  // Selecting text in the raw view must not close it.
  if (target.closest('pre')) return;
  const card = target.closest<HTMLElement>('[data-id]');
  const id = card?.dataset['id'];
  if (id === undefined) return;
  if (open.has(id)) open.delete(id);
  else open.add(id);
  render(true);
});

if (new URLSearchParams(location.search).has('demo')) {
  const times = demoArrivals(DEMO_MESSAGES.length, now());
  DEMO_MESSAGES.forEach((m, i) => receive(m, times[i]));
  const lastStatus = [...DEMO_MESSAGES].reverse().find((m) => m.type === 'status');
  if (lastStatus) setInterval(() => receive(lastStatus), DEMO_STATUS_MS);
} else {
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (e: MessageEvent) => receive(e.data);
}

narrowQuery.addEventListener('change', () => render(true));
setInterval(() => render(), CHECK_MS);
render(true);
