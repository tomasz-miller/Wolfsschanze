import { describe, expect, it } from 'vitest';
import { GLYPH_ADVANCE, GLYPH_H, GLYPH_W, drawText, textWidth } from '../../src/render/font';
import { SCREEN_H, SCREEN_W, createFramebuffer } from '../../src/render/framebuffer';
import { TEXT } from '../../src/ui/text';

const BG = 0x12345678;
const INK = 0xffeeddcc;

function inked(s: string, x = 10, y = 10): number[] {
  const fb = createFramebuffer(SCREEN_W, SCREEN_H);
  fb.out.fill(BG);
  drawText(fb, x, y, s, INK);
  const out: number[] = [];
  fb.out.forEach((v, i) => {
    if (v !== BG) out.push(i);
  });
  return out;
}

/** Every string in TEXT, nested ones included. */
function allText(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (v && typeof v === 'object') return Object.values(v).flatMap(allText);
  return [];
}

describe('5x7 pixel font', () => {
  it('has a non-empty glyph for every character in TEXT (but the DOM-only "ą") and every digit', () => {
    const chars = new Set([...allText(TEXT).join(''), ...'0123456789']);
    chars.delete(' ');
    chars.delete('ą');
    for (const ch of chars) expect(inked(ch).length, `glyph for ${JSON.stringify(ch)}`).toBeGreaterThan(0);
  });

  it('covers printable ASCII 33-126, glyphs distinct (but 0 and O) and inside their cell (plus one descender row)', () => {
    const seen = new Set<string>();
    for (let c = 33; c <= 126; c++) {
      const px = inked(String.fromCharCode(c));
      expect(px.length).toBeGreaterThan(0);
      for (const i of px) {
        const x = (i % SCREEN_W) - 10;
        const y = Math.floor(i / SCREEN_W) - 10;
        expect(x >= 0 && x < GLYPH_W && y >= 0 && y <= GLYPH_H).toBe(true);
      }
      seen.add(px.join());
    }
    expect(seen.size).toBe(93); // zero and capital O share the plain oval
  });

  it('draws space and unknown characters as a blank advance', () => {
    expect(inked(' ').length).toBe(0);
    expect(inked('é').length).toBe(0);
    const a = inked('A', 10 + GLYPH_ADVANCE);
    expect(inked('éA')).toEqual(a);
    expect(inked(' A')).toEqual(a);
  });

  it('textWidth is 6 px per character less the trailing gap', () => {
    expect(GLYPH_ADVANCE).toBe(6);
    expect(textWidth('')).toBe(0);
    expect(textWidth('A')).toBe(5);
    expect(textWidth('AB')).toBe(11);
    expect(textWidth(TEXT.lockedBrass)).toBe(TEXT.lockedBrass.length * 6 - 1);
  });

  it('writes the colour as given and clips at every edge', () => {
    const fb = createFramebuffer(SCREEN_W, SCREEN_H);
    fb.out.fill(BG);
    drawText(fb, 10, 10, 'H', INK);
    expect(fb.out[10 * SCREEN_W + 10]).toBe(INK);
    for (const [x, y] of [[-1000, -1000], [5000, 5000]]) expect(() => drawText(fb, x!, y!, 'MW#@', INK)).not.toThrow();
    // No wrap into the neighbouring row: a string cut at the left edge leaves the right edge alone, and the other way.
    const left = inked('MW#@', -3, 5);
    expect(left.length).toBeGreaterThan(0);
    for (const i of left) expect(i % SCREEN_W).toBeLessThan(4 * GLYPH_ADVANCE);
    const right = inked('MW#@', SCREEN_W - 2, 5);
    expect(right.length).toBeGreaterThan(0);
    for (const i of right) expect(i % SCREEN_W).toBeGreaterThanOrEqual(SCREEN_W - 2);
    for (const i of inked('MW', 5, SCREEN_H - 3)) expect(Math.floor(i / SCREEN_W)).toBeGreaterThanOrEqual(SCREEN_H - 3);
    for (const i of inked('MW', 5, -4)) expect(Math.floor(i / SCREEN_W)).toBeLessThan(4);
  });
});
