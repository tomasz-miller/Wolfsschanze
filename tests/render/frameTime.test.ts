import { describe, expect, it } from 'vitest';
import { drawText } from '../../src/render/font';
import { SCREEN_H, SCREEN_W, createFramebuffer } from '../../src/render/framebuffer';
import { TEXT_INK, drawFrameTime } from '../../src/render/screens';

const GREY = 0xff808080;

describe('drawFrameTime', () => {
  it('draws the frame time to one decimal, small, in the top-left corner of the view', () => {
    const fb = createFramebuffer(SCREEN_W, SCREEN_H);
    fb.out.fill(GREY);
    drawFrameTime(fb, 16.66);
    const want = createFramebuffer(SCREEN_W, SCREEN_H);
    want.out.fill(GREY);
    let inked = 0;
    fb.out.forEach((v, i) => {
      if (v === GREY) return;
      expect(i % SCREEN_W).toBeLessThan(64);
      expect(Math.floor(i / SCREEN_W)).toBeLessThan(12);
      if (v === TEXT_INK) inked++;
    });
    drawText(want, 0, 0, '16.7 ms', TEXT_INK);
    expect(inked).toBe(want.out.filter((v) => v === TEXT_INK).length);
  });
});
