import { beforeAll, describe, expect, it } from 'vitest';
import { COLORS, cssColor } from '../../src/console/colors';
import { initialState, type ConsoleState, type DecisionCard } from '../../src/console/model';
import { LAYOUT_NARROW_MAX, renderHtml } from '../../src/console/view';

/** The split-screen (narrow) layout of the console and the no-session board (look gate round 1). */

const NOW = 100_000;

function live(over: Partial<ConsoleState> = {}): ConsoleState {
  return {
    ...initialState(),
    session: 's',
    status: 'connected',
    arms: ['v1', 'v2'],
    board: {
      playerHealth: 80,
      enemiesAlive: 7,
      enemiesTotal: 11,
      byPrompt: { v1: { decisions: 3, meanScore: 12, dmgDealt: 40, deaths: 1, lifetimes: [600], outcomes: 3, scoreSum: 36 } },
    },
    lastMessageAt: NOW - 100,
    ...over,
  };
}

function card(over: Partial<DecisionCard> = {}): DecisionCard {
  return {
    decision: '1:2:840',
    squad: 2,
    prompt: 'v1',
    situation: '2 of 2 alive, player in sight.',
    orders: [
      { id: 'hold', p: 0.25 },
      { id: 'push', p: 0.75 },
    ],
    aggression: [0.2, 0.5, 0.3],
    chosen: 'push',
    latencyMs: 412,
    raw: { request: { state: { situation: 'x' } }, answer: { ok: true } },
    ...over,
  };
}

const runs = Array.from({ length: 10 }, (_, i) => ({
  level: `run-${String(i).padStart(2, '0')}`,
  result: 'died' as const,
  ticks: 600,
  playerDamageTaken: 100,
  damageByPrompt: { v1: 35 },
  decisionsByPrompt: { v1: 4 },
}));

/** The data-scale of the pixel text `text`. */
function scaleOf(html: string, text: string): number {
  const m = new RegExp(`data-pixel="${text}" data-scale="(\\d+)"`).exec(html);
  if (!m) throw new Error(`no pixel text ${text}`);
  return Number(m[1]);
}

/** The data-color of the pixel text `text`. */
function colorOf(html: string, text: string): string {
  const m = new RegExp(`data-pixel="${text}" data-scale="\\d+" data-color="([^"]*)"`).exec(html);
  if (!m) throw new Error(`no pixel text ${text}`);
  return m[1]!;
}

// tsconfig has no Node types: load node:fs the way view.test.ts does.
const NODE_FS = 'node:fs';
const readText = async (url: URL): Promise<string> =>
  ((await import(/* @vite-ignore */ NODE_FS)) as { readFileSync(path: URL, encoding: 'utf8'): string }).readFileSync(url, 'utf8');

describe('layout breakpoint', () => {
  let css = '';
  let mainTs = '';

  beforeAll(async () => {
    css = (await readText(new URL('../../src/console/console.css', import.meta.url))).replace(/\/\*[\s\S]*?\*\//g, '');
    mainTs = await readText(new URL('../../src/console/main.ts', import.meta.url));
  });

  it('is 1599 px, and the CSS narrow block uses the same number', () => {
    expect(LAYOUT_NARROW_MAX).toBe(1599);
    expect(css).toContain(`@media (max-width: ${LAYOUT_NARROW_MAX}px)`);
    // No other breakpoint reaches above it: wide windows get the wide rules only.
    const widths = [...css.matchAll(/@media[^{]*\(max-width:\s*(\d+)px\)/g)].map((m) => Number(m[1]));
    expect(Math.max(...widths)).toBe(LAYOUT_NARROW_MAX);
    expect(css).not.toMatch(/@media[^{]*min-width/);
  });

  it('wraps the narrow run line and caps the strip at 40vh below 900 px', () => {
    const block = /@media \(max-width: 899px\) \{([\s\S]*)$/.exec(css)![1]!;
    expect(block).toMatch(/\.runs li \{[^}]*flex-wrap:\s*wrap/);
    expect(block).not.toMatch(/\.board \{[^}]*max-height/);
  });

  it('keeps font sizes in px (no clamp or viewport units)', () => {
    expect(css).not.toMatch(/font(?:-size)?:[^;]*(?:clamp|vw|vh|vmin|vmax|calc)/);
  });

  it('has main.ts pick the layout from the same constant', () => {
    expect(mainTs).toContain('matchMedia(`(max-width: ${LAYOUT_NARROW_MAX}px)`)');
  });
});

describe('renderHtml layouts', () => {
  const s = live({ cards: [card()], runs });

  it('renders the wide layout by default, unchanged', () => {
    const wide = renderHtml(s, NOW);
    expect(renderHtml(s, NOW, new Set(), 'wide')).toBe(wide);
    expect(wide).toMatch(/^<div class="console">/);
    expect(wide).not.toContain('narrow');
    expect(wide.indexOf('<section class="stream"')).toBeLessThan(wide.indexOf('<section class="board"'));
  });

  it('marks the narrow root and uses smaller integer pixel scales', () => {
    const wide = renderHtml(s, NOW);
    const narrow = renderHtml(s, NOW, new Set(), 'narrow');
    expect(narrow).toMatch(/^<div class="console narrow">/);
    expect(renderHtml({ ...s, lastMessageAt: NOW - 60_000 }, NOW, new Set(), 'narrow')).toMatch(/^<div class="console narrow stale">/);
    for (const text of ['WOLFSSCHANZE', 'TACTICAL AI', '80', '7/11', 'HP', 'ENEMIES', 'A v1', 'B v2']) {
      expect(scaleOf(narrow, text), text).toBeLessThan(scaleOf(wide, text));
      expect(scaleOf(narrow, text), text).toBeGreaterThanOrEqual(3);
    }
    expect(scaleOf(narrow, '80')).toBeGreaterThan(scaleOf(narrow, 'HP'));
    for (const m of narrow.matchAll(/data-scale="([^"]*)"/g)) expect(m[1]).toMatch(/^\d+$/);
  });

  it('draws the narrow title at scale 4 and the wide one at 5', () => {
    expect(scaleOf(renderHtml(s, NOW, new Set(), 'narrow'), 'WOLFSSCHANZE')).toBe(4);
    expect(scaleOf(renderHtml(s, NOW), 'WOLFSSCHANZE')).toBe(5);
  });

  it('does not repeat "no decisions yet" in the narrow strip, only in the wide one', () => {
    const base = live({});
    const empty = { ...base, board: { ...base.board, byPrompt: {} } };
    expect(renderHtml(empty, NOW, new Set(), 'narrow')).not.toContain('<p class="dim">no decisions yet</p>');
    expect(renderHtml(empty, NOW, new Set(), 'wide')).toContain('<p class="dim">no decisions yet</p>');
  });

  it('puts the board strip above the stream, with the whole versions table and the last 3 runs', () => {
    const narrow = renderHtml(s, NOW, new Set(), 'narrow');
    expect(narrow.indexOf('<section class="board"')).toBeLessThan(narrow.indexOf('<section class="stream"'));
    expect(narrow).toContain('<th>decisions</th><th>score</th><th>dmg</th><th>deaths</th><th>life</th>');
    const shown = [...narrow.matchAll(/<span class="level">(run-\d\d)<\/span>/g)].map((m) => m[1]);
    expect(shown).toEqual(['run-09', 'run-08', 'run-07']);
    // Compact: level, result, time, hp and damage by prompt on one line.
    expect(narrow).toMatch(/<span class="level">run-09<\/span><span class="result warn">died<\/span><span class="num">10\.0 s<\/span><span class="num lost">−100 hp<\/span><span class="run-dmg"><span class="dim">dmg<\/span> v1 35<\/span>/);
  });

  it('keeps the whole card in the narrow layout', () => {
    const wide = renderHtml(s, NOW, new Set(['1:2:840']));
    const narrow = renderHtml(s, NOW, new Set(['1:2:840']), 'narrow');
    const cardOf = (html: string): string => /<article[\s\S]*?<\/article>/.exec(html)![0];
    expect(cardOf(narrow)).toBe(cardOf(wide));
    expect(cardOf(narrow).match(/class="bar-row/g)).toHaveLength(9);
    expect(cardOf(narrow)).toContain('<pre class="raw">');
  });
});

describe('no session (the game is in a menu)', () => {
  const menu = live({ board: { playerHealth: 0, enemiesAlive: 0, enemiesTotal: 0, byPrompt: {} } });

  for (const layout of ['wide', 'narrow'] as const) {
    it(`shows dashes in the secondary colour, never a red 0 HP (${layout})`, () => {
      const html = renderHtml(menu, NOW, new Set(), layout);
      expect(html).not.toContain('data-pixel="0"');
      expect(html).not.toContain('data-pixel="0/0"');
      expect(colorOf(html, '-')).toBe(cssColor(COLORS.inkSecondary));
      expect(colorOf(html, '-/-')).toBe(cssColor(COLORS.inkSecondary));
      expect(html).toContain('aria-label="–"');
      expect(html).not.toContain(`data-color="${cssColor(COLORS.warn)}"`);
    });

    it(`still shows a low HP in red during a session (${layout})`, () => {
      const html = renderHtml(live({ board: { playerHealth: 10, enemiesAlive: 0, enemiesTotal: 11, byPrompt: {} } }), NOW, new Set(), layout);
      expect(colorOf(html, '10')).toBe(cssColor(COLORS.warn));
      expect(colorOf(html, '0/11')).toBe(cssColor(COLORS.inkBright));
    });
  }
});
