import { describe, expect, it } from 'vitest';
import { GLYPH_ADVANCE, GLYPH_H, GLYPH_W, drawText } from '../../src/render/font';
import { SCREEN_H, SCREEN_W, createFramebuffer } from '../../src/render/framebuffer';

function inked(s: string): number[] {
  const fb = createFramebuffer(SCREEN_W, SCREEN_H);
  drawText(fb, 10, 10, s, 0xffffffff);
  const out: number[] = [];
  fb.out.forEach((v, i) => {
    if (v !== 0) out.push(i);
  });
  return out;
}

describe('the "ą" glyph', () => {
  it('is drawn, differs from "a" and stays in its cell plus the descender row', () => {
    const a = inked('a');
    const ogonek = inked('ą');
    expect(ogonek.length).toBeGreaterThan(a.length);
    expect(ogonek).toEqual(expect.arrayContaining(a));
    for (const i of ogonek) {
      const x = (i % SCREEN_W) - 10;
      const y = Math.floor(i / SCREEN_W) - 10;
      expect(x >= 0 && x < GLYPH_W && y >= 0 && y <= GLYPH_H).toBe(true);
    }
    // The ogonek hangs below the baseline, in the descender row.
    expect(ogonek.some((i) => Math.floor(i / SCREEN_W) - 10 === GLYPH_H)).toBe(true);
    // One advance like any other glyph.
    expect(inked('Dąb').length).toBe(inked('D').length + ogonek.length + inked('b').length);
    expect(GLYPH_ADVANCE).toBe(6);
  });
});
