import { describe, expect, it } from 'vitest';
import { C, PALETTE } from '../../src/art/palette';
import { abgrFromCss, cssColor } from '../../src/console/colors';
import { DEMO_MESSAGES } from '../../src/console/demo';
import { initialState, reduce, type ConsoleState, type DecisionCard } from '../../src/console/model';
import { pixelImage } from '../../src/console/pixelText';
import { escapeHtml, renderHtml } from '../../src/console/view';
import { GLYPH_H, textWidth } from '../../src/render/font';
import { HUD_WARN, VALUE } from '../../src/render/hud';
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
