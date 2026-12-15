import { beforeAll, describe, expect, it } from 'vitest';
import { C, PALETTE } from '../../src/art/palette';
import { COLORS, abgrFromCss, cssColor, cssVars } from '../../src/console/colors';
import { DEMO_MESSAGES } from '../../src/console/demo';
import { initialState, reduce, type ConsoleState, type DecisionCard } from '../../src/console/model';
import { pixelImage } from '../../src/console/pixelText';
import { escapeHtml, printRaw, renderHtml } from '../../src/console/view';
import { GLYPH_H, textWidth } from '../../src/render/font';
import { HUD_WARN, VALUE, VALUE_IDLE } from '../../src/render/hud';
import type { DecisionOutcome } from '../../src/tactics/outcome';

const NOW = 100_000;

/** A live (not stale) state with the given cards and board. */
function live(over: Partial<ConsoleState> = {}): ConsoleState {
  return {
    ...initialState(),
    session: 's',
    status: 'connected',
    arms: ['v1', 'v2'],
    board: { playerHealth: 80, enemiesAlive: 7, enemiesTotal: 11, byPrompt: {} },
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

function outcome(over: Partial<DecisionOutcome> = {}): DecisionOutcome {
  return {
    decision: '1:2:840',
    squad: 2,
    prompt: 'v1',
    order: 'push',
    startTick: 840,
    endTick: 1200,
    reason: 'ttl',
    dmgDealt: 10,
    killedPlayer: false,
    hpLost: 25,
    deaths: 1,
    score: -65,
    ...over,
  };
}

/** The HTML of the card with this decision id: from its opening tag to the next card or the end of the column. */
function cardHtml(html: string, id: string): string {
  const start = html.indexOf(`data-id="${id}"`);
  expect(start).toBeGreaterThanOrEqual(0);
  const next = html.indexOf('data-id="', start + 1);
  return html.slice(start, next < 0 ? undefined : next);
}

describe('cssColor', () => {
  it('turns the packed ABGR of the HUD into a CSS rgb()', () => {
    expect(cssColor(VALUE)).toBe('rgb(214, 206, 188)');
    expect(cssColor(HUD_WARN)).toBe('rgb(206, 56, 44)');
  });

  it('round-trips through abgrFromCss and falls back to VALUE on anything else', () => {
    expect(abgrFromCss(cssColor(HUD_WARN))).toBe(HUD_WARN);
    expect(abgrFromCss('red')).toBe(VALUE);
    expect(abgrFromCss('rgb(300, 0, 0)')).toBe(VALUE);
  });
});

describe('pixelImage', () => {
  it('draws the game font at one pixel per font pixel, transparent where no glyph is set', () => {
    const img = pixelImage('HP', VALUE);
    expect(img.width).toBe(textWidth('HP'));
    expect(img.height).toBe(GLYPH_H + 1);
    expect(img.data.length).toBe(img.width * img.height * 4);
    // 'H' has its left column set on the top row; the letter space after it (column 5) is empty.
    expect([...img.data.slice(0, 4)]).toEqual([214, 206, 188, 255]);
    expect(img.data[5 * 4 + 3]).toBe(0);
  });

  it('gives an empty string a 1x1 transparent image', () => {
    const img = pixelImage('', VALUE);
    expect(img.width).toBe(1);
    expect([...img.data]).toEqual([0, 0, 0, 0]);
  });
});

describe('escapeHtml', () => {
  it('escapes the five HTML specials', () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe('&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  });
});

describe('renderHtml', () => {
  it('shows "waiting for game" and no board numbers before any message', () => {
    const html = renderHtml(initialState(), NOW);
    expect(html).toContain('waiting for game');
    expect(html).toContain('data-pixel="-/-"');
  });

  it('shows "waiting for game" once the state is stale, and not while it is live', () => {
    const s = live({ cards: [card()] });
    expect(renderHtml(s, NOW)).not.toContain('waiting for game');
    expect(renderHtml({ ...s, lastMessageAt: NOW - 60_000 }, NOW)).toContain('waiting for game');
  });

  it('escapes a script in the situation and in the raw answer', () => {
    const c = card({
      situation: '<script>alert(1)</script>',
      raw: { request: { note: '<script>x()</script>' }, answer: { text: '</pre><script>alert(2)</script>' } },
    });
    const html = renderHtml(live({ cards: [c] }), NOW, new Set([c.decision]));
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;script&gt;alert(2)');
  });

  it('marks an outcome with score < 0 as negative and one with score >= 0 not', () => {
    const neg = card({ decision: 'a', outcome: outcome({ decision: 'a', score: -65 }) });
    const pos = card({ decision: 'b', outcome: outcome({ decision: 'b', score: 24, deaths: 0, hpLost: 0 }) });
    const html = renderHtml(live({ cards: [neg, pos] }), NOW);
    expect(cardHtml(html, 'a')).toMatch(/class="outcome negative"/);
    expect(cardHtml(html, 'b')).toMatch(/class="outcome"/);
    expect(cardHtml(html, 'b')).not.toContain('negative');
  });

  it('shows the raw request and answer in a <pre> for open cards only', () => {
    const a = card({ decision: 'a', raw: { request: { marker: 'REQ-A' }, answer: { marker: 'ANS-A' } } });
    const b = card({ decision: 'b', raw: { request: { marker: 'REQ-B' }, answer: null } });
    const html = renderHtml(live({ cards: [a, b] }), NOW, new Set(['a']));
    expect(cardHtml(html, 'a')).toContain('<pre');
    expect(cardHtml(html, 'a')).toContain('REQ-A');
    expect(cardHtml(html, 'a')).toContain('ANS-A');
    expect(cardHtml(html, 'b')).not.toContain('<pre');
    expect(html).not.toContain('REQ-B');
    expect(renderHtml(live({ cards: [a, b] }), NOW)).not.toContain('<pre');
  });

  it('prints arrays of primitives on one line in the raw view and leaves strings as they are', () => {
    const c = card({ raw: { request: { tile: [6.5, 14.5], note: '[\n x ]', nested: [{ a: 1 }] }, answer: null } });
    const html = renderHtml(live({ cards: [c] }), NOW, new Set([c.decision]));
    expect(html).toContain('&quot;tile&quot;: [6.5, 14.5]');
    expect(html).toContain('&quot;note&quot;: &quot;[\\n x ]&quot;');
    expect(html).toMatch(/&quot;nested&quot;: \[\n +\{/);
  });

  it('renders a raw value JSON cannot print without throwing', () => {
    const cyclic: Record<string, unknown> = {};
    cyclic['self'] = cyclic;
    const c = card({ raw: { request: cyclic, answer: 10n } });
    expect(() => renderHtml(live({ cards: [c] }), NOW, new Set([c.decision]))).not.toThrow();
  });

  it('renders non-finite numbers as "–"', () => {
    const c = card({ latencyMs: Number.NaN, aggression: [Number.NaN, Infinity, 0], outcome: outcome({ score: Infinity, dmgDealt: Number.NaN }) });
    const s = live({
      cards: [c],
      board: {
        playerHealth: Number.NaN,
        enemiesAlive: Infinity,
        enemiesTotal: -Infinity,
        byPrompt: { v1: { decisions: Number.NaN, meanScore: Infinity, dmgDealt: 0, deaths: 0, lifetimes: [Number.NaN], outcomes: 1, scoreSum: 0 } },
      },
      runs: [{ level: 'Gatehouse', result: 'died', ticks: Number.NaN, playerDamageTaken: Infinity, damageByPrompt: {}, decisionsByPrompt: {} }],
    });
    const html = renderHtml(s, NOW);
    expect(html).not.toMatch(/NaN|Infinity/);
    expect(html).toContain('–');
    // The game font has no "–": pixel text draws a hyphen instead.
    expect(html).not.toMatch(/data-pixel="[^"]*–/);
    expect(html).toContain('data-pixel="-/-"');
  });

  it('escapes a hostile prompt id, squad and arm name, also in pixel-text attributes', () => {
    const evil = '"><img src=x onerror=alert(1)>';
    const c = card({ prompt: evil, squad: evil as unknown as number });
    const s = live({
      cards: [c],
      arms: [evil, 'v2'],
      board: {
        playerHealth: 50,
        enemiesAlive: 3,
        enemiesTotal: 5,
        byPrompt: { [evil]: { decisions: 1, meanScore: 0, dmgDealt: 0, deaths: 0, lifetimes: [], outcomes: 0, scoreSum: 0 } },
      },
      runs: [{ level: evil, result: 'died', ticks: 60, playerDamageTaken: 1, damageByPrompt: { [evil]: 1 }, decisionsByPrompt: {} }],
    });
    const html = renderHtml(s, NOW, new Set([c.decision]));
    expect(html).not.toContain('<img');
    expect(html).not.toContain('"><img');
    expect(html).toMatch(/data-pixel="[^"]*&quot;&gt;&lt;img/);
  });

  it('colours arm A brass and arm B iron', () => {
    const html = renderHtml(live({ cards: [card({ prompt: 'v2' })] }), NOW);
    const [br, bg, bb] = PALETTE[C.brass]!;
    const [ir, ig, ib] = PALETTE[C.iron]!;
    expect(html).toContain(`rgb(${br}, ${bg}, ${bb})`);
    expect(html).toContain(`rgb(${ir}, ${ig}, ${ib})`);
  });

  it('renders the demo session: every card, the board per version and the run', () => {
    let s = initialState();
    DEMO_MESSAGES.forEach((m, i) => (s = reduce(s, m, NOW - 1000 + i)));
    const html = renderHtml(s, NOW);
    expect(html).not.toContain('waiting for game');
    for (const c of s.cards) expect(html).toContain(`data-id="${c.decision}"`);
    expect(html).toContain('Gatehouse');
    // v1's mean lifetime: (1330 - 780 + 1640 - 780) / 2 ticks = 705 ticks = 11.8 s.
    expect(html).toContain('11.8');
  });
});

describe('printRaw (fix round 1)', () => {
  it('prints 30 numbers followed by an object at depth 3 like JSON.stringify, in well under 100 ms', () => {
    const v = { a: { b: { c: [...Array.from({ length: 30 }, (_, i) => i + 1), { x: 1 }] } } };
    const t0 = performance.now();
    const out = printRaw(v);
    const ms = performance.now() - t0;
    expect(out).toBe(JSON.stringify(v, null, 2));
    expect(ms).toBeLessThan(100);
  });

  it('prints an array of primitives on one line and anything else like JSON.stringify(v, null, 2)', () => {
    const v = { tile: [6.5, 14.5], flags: [true, null, 'a"b'], empty: [], obj: {}, nested: [{ a: 1 }], skip: undefined };
    expect(printRaw(v)).toBe(
      '{\n  "tile": [6.5, 14.5],\n  "flags": [true, null, "a\\"b"],\n  "empty": [],\n  "obj": {},\n  "nested": [\n    {\n      "a": 1\n    }\n  ]\n}',
    );
    expect(printRaw([1, Number.NaN, undefined])).toBe('[1, null, null]');
    expect(printRaw(10n)).toBe('"10n"');
    expect(printRaw('<x>')).toBe('"<x>"');
  });

  it('marks a cycle as [Circular] instead of throwing, and prints a shared (non-cyclic) object twice', () => {
    const cyclic: Record<string, unknown> = { n: 1 };
    cyclic['self'] = cyclic;
    expect(() => printRaw(cyclic)).not.toThrow();
    expect(printRaw(cyclic)).toContain('"self": "[Circular]"');
    const shared = { k: 1 };
    expect(printRaw({ a: shared, b: shared })).toBe(JSON.stringify({ a: shared, b: shared }, null, 2));
  });

  it('stops at depth 20 with "…"', () => {
    let deep: unknown = { end: true };
    for (let i = 0; i < 40; i++) deep = { d: deep };
    const out = printRaw(deep);
    expect(out).toContain('…');
    expect(out).not.toContain('end');
  });

  it('truncates the printed text to 200 000 characters with a note', () => {
    const big = Array.from({ length: 50_000 }, (_, i) => ({ i, s: 'x'.repeat(10) }));
    const out = printRaw(big);
    expect(out.length).toBeLessThanOrEqual(200_000 + '\n... truncated'.length);
    expect(out.endsWith('\n... truncated')).toBe(true);
  });

  it('keeps the raw view escaped, also for a cyclic value', () => {
    const cyclic: Record<string, unknown> = { note: '<script>alert(3)</script>' };
    cyclic['self'] = cyclic;
    const c = card({ raw: { request: cyclic, answer: { v: [1, '<b>'] } } });
    const html = renderHtml(live({ cards: [c] }), NOW, new Set([c.decision]));
    expect(html).not.toMatch(/<script|<b>/i);
    expect(html).toContain('&lt;script&gt;alert(3)');
    expect(html).toContain('[Circular]');
  });
});

describe('pixel text bounds (fix round 1)', () => {
  /** Every `attr="…"` value of the pixel-text canvases in `html`. */
  const attrs = (html: string, attr: string): string[] =>
    [...html.matchAll(new RegExp(`<canvas class="px[^>]*\\b${attr}="([^"]*)"`, 'g'))].map((m) => m[1]!);

  it('cuts pixel text to 24 characters with "..." in data-pixel and aria-label', () => {
    const long = 'v'.repeat(30) + 'TAIL';
    const html = renderHtml(live({ arms: [long, 'v2'], cards: [card()] }), NOW);
    const pixel = attrs(html, 'data-pixel');
    const aria = attrs(html, 'aria-label');
    for (const t of [...pixel, ...aria]) expect(t.length).toBeLessThanOrEqual(24);
    expect(pixel).toContain(`A ${'v'.repeat(19)}...`);
    expect(aria).toContain(`A ${'v'.repeat(19)}...`);
    expect(html).not.toContain('TAIL');
  });

  it('clips pixelImage so the drawn width times the scale stays within 4096', () => {
    const long = 'W'.repeat(5000);
    expect(pixelImage(long, VALUE).width).toBeLessThanOrEqual(4096);
    const img = pixelImage(long, VALUE, 9);
    expect(img.width * 9).toBeLessThanOrEqual(4096);
    expect(img.width).toBeGreaterThan(4096 / 9 - 2 * 6);
    expect(img.data.length).toBe(img.width * img.height * 4);
    expect(pixelImage('HP', VALUE, 9).width).toBe(textWidth('HP'));
  });
});

/** WCAG relative luminance of a packed ABGR colour. */
function luminance(c: number): number {
  const lin = (v: number): number => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c & 255) + 0.7152 * lin((c >>> 8) & 255) + 0.0722 * lin((c >>> 16) & 255);
}
const contrast = (a: number, b: number): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

// The project has no Node types (tsconfig `types: []`): node:fs through a non-literal dynamic import, as in
// tests/tactics/benchFixtures.test.ts.
const NODE_FS = 'node:fs';
const readText = async (url: URL): Promise<string> =>
  ((await import(/* @vite-ignore */ NODE_FS)) as { readFileSync(path: URL, encoding: 'utf8'): string }).readFileSync(url, 'utf8');

describe('secondary text (fix round 1)', () => {
  let css = '';
  beforeAll(async () => {
    // Without comments, so a rule's selector list starts at its first selector.
    css = (await readText(new URL('../../src/console/console.css', import.meta.url))).replace(/\/\*[\s\S]*?\*\//g, '');
  });

  it('is the midpoint of VALUE_IDLE and VALUE with contrast >= 4.5:1 on the card panel', () => {
    expect(cssColor(COLORS.inkSecondary)).toBe('rgb(159, 153, 140)');
    expect(contrast(COLORS.inkSecondary, COLORS.panel)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(COLORS.inkSecondary, COLORS.bg)).toBeGreaterThanOrEqual(4.5);
    expect(cssVars()['--ink-secondary']).toBe('rgb(159, 153, 140)');
  });

  it('uses no font size below 22 px and VALUE_IDLE only for decoration', () => {
    const sizes = [...css.matchAll(/font(?:-size)?:\s*(\d+)px/g)].map((m) => Number(m[1]));
    expect(sizes.length).toBeGreaterThan(0);
    for (const s of sizes) expect(s).toBeGreaterThanOrEqual(22);
    // --ink-dim (VALUE_IDLE) only in the lamp's glow: no text colour.
    expect(css.match(/var\(--ink-dim\)/g)).toEqual(['var(--ink-dim)']);
    expect(css).toMatch(/box-shadow:[^;]*var\(--ink-dim\)/);
    let s = initialState();
    DEMO_MESSAGES.forEach((m, i) => (s = reduce(s, m, NOW - 1000 + i)));
    expect(renderHtml(s, NOW)).not.toContain(cssColor(VALUE_IDLE));
    expect(renderHtml(initialState(), NOW)).not.toContain(cssColor(VALUE_IDLE));
  });

  it('lets long message text wrap anywhere and keeps the columns at 60/40 without growing', () => {
    for (const sel of ['.situation', '.card-head .prompt', '.outcome', '.run-head', '.status-text']) {
      const i = css.indexOf(`${sel} {`) >= 0 ? css.indexOf(`${sel} {`) : css.indexOf(`${sel},`);
      expect(i, sel).toBeGreaterThanOrEqual(0);
    }
    const wrapRules = [...css.matchAll(/([^{}]+)\{[^}]*overflow-wrap:\s*anywhere[^}]*\}/g)].map((m) => m[1]!);
    const selectors = wrapRules.flatMap((r) => r.split(',').map((x: string) => x.trim()));
    for (const sel of ['.situation', '.card-head .prompt', '.outcome', '.run-head', '.status-text']) expect(selectors).toContain(sel);
    expect(css).toMatch(/grid-template-columns:\s*minmax\(0,\s*60fr\)\s+minmax\(0,\s*40fr\)/);
  });
});

describe('board and stream details (fix round 1)', () => {
  it('lists at most 8 runs, newest first', () => {
    const runs = Array.from({ length: 10 }, (_, i) => ({
      level: `run-${String(i).padStart(2, '0')}`,
      result: 'died' as const,
      ticks: 600,
      playerDamageTaken: 100,
      damageByPrompt: {},
      decisionsByPrompt: {},
    }));
    const html = renderHtml(live({ runs }), NOW);
    const shown = [...html.matchAll(/<span class="level">(run-\d\d)<\/span>/g)].map((m) => m[1]);
    expect(shown).toEqual(['run-09', 'run-08', 'run-07', 'run-06', 'run-05', 'run-04', 'run-03', 'run-02']);
  });

  it('shows the mean latency of the cards in the top bar', () => {
    const cards = [card({ decision: 'a', latencyMs: 100 }), card({ decision: 'b', latencyMs: 200 }), card({ decision: 'c', latencyMs: 330 })];
    const html = renderHtml(live({ cards }), NOW);
    const m = /<div class="avg-latency">.*?<span class="num">([^<]*)<\/span>/.exec(html);
    expect(m?.[1]).toBe(`${Math.round((100 + 200 + 330) / 3)} ms`);
  });

  it('draws 6 order bars and 3 aggression bars per card, the chosen order highlighted', () => {
    const html = cardHtml(renderHtml(live({ cards: [card({ chosen: 'flank' })] }), NOW), '1:2:840');
    const orders = /<div class="orders">(.*?)<\/div><div class="aggression">/.exec(html)![1]!;
    const aggression = /<div class="aggression">(.*?)<\/div><div class="outcome/.exec(html)![1]!;
    expect(orders.match(/class="bar-row/g)).toHaveLength(6);
    expect(aggression.match(/class="bar-row/g)).toHaveLength(3);
    const chosen = [...orders.matchAll(/<div class="bar-row chosen"><span class="bar-label">([^<]*)</g)].map((m) => m[1]);
    expect(chosen).toEqual(['flank']);
    expect(aggression).not.toContain('chosen');
  });
});
