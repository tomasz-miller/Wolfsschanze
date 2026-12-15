import type { TelemetryMessage } from '../tactics/telemetry';
import { cssVars } from './colors';
import { DEMO_MESSAGES } from './demo';
import { initialState, isStale, reduce, type ConsoleState } from './model';
import { drawPixelCanvases } from './pixelText';
import { renderHtml } from './view';

/**
 * The tactical AI console (console.html, dev only): a second window that shows the decisions of a `?dev` game live.
 * It listens on the BroadcastChannel the game's dev telemetry posts to (game.ts), folds every message into the state
 * with `reduce` and redraws the page at most 4 times a second, only when the state or its stale flag changed.
 * `?demo` plays DEMO_MESSAGES instead (no game, no channel) and repeats the last status every second, so it never goes
 * stale. A click on a decision card shows or hides its raw request and answer.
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

const now = (): number => performance.now();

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

/** Rebuilds the page if the state or the stale flag changed since the last render (or always with `force`). */
function render(force = false): void {
  const t = now();
  const stale = isStale(state, t);
  if (!force && state === drawnState && stale === drawnStale) return;
  // A rebuild would drop a text selection in a raw view: wait until it is gone.
  if (!force && selectingRaw()) return;
  for (const id of open) if (!state.cards.some((c) => c.decision === id)) open.delete(id);
  // innerHTML replaces the scrolling columns, so keep where they were scrolled to.
  const scroll = [...el.querySelectorAll<HTMLElement>('.stream, .board')].map((n) => n.scrollTop);
  el.innerHTML = renderHtml(state, t, open);
  el.querySelectorAll<HTMLElement>('.stream, .board').forEach((n, i) => (n.scrollTop = scroll[i] ?? 0));
  drawPixelCanvases(el);
  drawnState = state;
  drawnStale = stale;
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
  const t0 = now() - DEMO_MESSAGES.length;
  DEMO_MESSAGES.forEach((m, i) => receive(m, t0 + i));
  const lastStatus = [...DEMO_MESSAGES].reverse().find((m) => m.type === 'status');
  if (lastStatus) setInterval(() => receive(lastStatus), DEMO_STATUS_MS);
} else {
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (e: MessageEvent) => receive(e.data);
}

render(true);
setInterval(() => render(), CHECK_MS);
