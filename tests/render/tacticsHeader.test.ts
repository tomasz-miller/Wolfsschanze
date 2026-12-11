import { describe, expect, it } from 'vitest';
import { GLYPH_H, textWidth } from '../../src/render/font';
import { SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import { TACTICS_LOG_Y, drawTacticsHeader, tacticsHeaderText, type TacticsHeader } from '../../src/render/screens';

const GREY = 0xff808080;
/** Row 2, seven glyph rows plus the descender row of "squads", plus the 1 px shadow. */
const TOP = 2;
const BOTTOM = TOP + GLYPH_H + 1;

function drawn(h: TacticsHeader): Uint32Array {
  const fb = createFramebuffer(SCREEN_W, SCREEN_H);
  fb.out.fill(GREY);
  drawTacticsHeader(fb, h);
  return fb.out;
}

describe('tacticsHeaderText', () => {
  it('names every advisor status in plain ASCII', () => {
    expect(tacticsHeaderText('off', 0, 0)).toBe('AI off  squads 0  decisions 0');
    expect(tacticsHeaderText('checking', 1, 2)).toBe('AI checking  squads 1  decisions 2');
    expect(tacticsHeaderText('connected', 2, 37)).toBe('AI connected  squads 2  decisions 37');
    expect(tacticsHeaderText('noServer', 0, 5)).toBe('AI no server  squads 0  decisions 5');
    expect(tacticsHeaderText('denied', 3, 1234)).toBe('AI blocked  squads 3  decisions 1234');
  });
});

describe('drawTacticsHeader', () => {
  it('draws right-aligned at the top of the view, clear of the log and the HUD', () => {
    const h: TacticsHeader = { status: 'connected', squads: 12, total: 98765 };
    const left = SCREEN_W - textWidth(tacticsHeaderText(h.status, h.squads, h.total)) - 3;
    expect(BOTTOM).toBeLessThan(TACTICS_LOG_Y);
    let inked = 0;
    drawn(h).forEach((v, i) => {
      if (v === GREY) return;
      const x = i % SCREEN_W;
      const y = Math.floor(i / SCREEN_W);
      expect(y).toBeGreaterThanOrEqual(TOP);
      expect(y).toBeLessThanOrEqual(BOTTOM);
      expect(y).toBeLessThan(VIEW_H);
      expect(x).toBeGreaterThanOrEqual(left);
      expect(x).toBeLessThan(SCREEN_W);
      inked++;
    });
    expect(inked).toBeGreaterThan(0);
  });

  it('draws with no squads and no decisions', () => {
    expect(drawn({ status: 'off', squads: 0, total: 0 }).some((v) => v !== GREY)).toBe(true);
  });
});
