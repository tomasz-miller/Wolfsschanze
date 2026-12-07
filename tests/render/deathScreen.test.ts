import { describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS } from '../../src/game/options';
import { drawText } from '../../src/render/font';
import { SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import type { Framebuffer } from '../../src/render/framebuffer';
import { TEXT_INK, drawScreen } from '../../src/render/screens';
import { enterScreen, initialUi } from '../../src/ui/menu';
import { TEXT } from '../../src/ui/text';

const VIEW_GREY = 0xff808080;
const HUD_GREY = 0xff404040;
const dead = () => enterScreen(initialUi({ ...DEFAULT_OPTIONS }, true, 0), 'dead', 0);

function frame(): Framebuffer {
  const fb = createFramebuffer(SCREEN_W, SCREEN_H);
  fb.out.fill(VIEW_GREY, 0, VIEW_H * SCREEN_W);
  fb.out.fill(HUD_GREY, VIEW_H * SCREEN_W);
  return fb;
}
const count = (fb: Framebuffer, c: number): number => fb.out.reduce((n, v) => (v === c ? n + 1 : n), 0);
function textPixels(): number {
  const probe = createFramebuffer(SCREEN_W, SCREEN_H);
  drawText(probe, 0, 0, TEXT.died, 1);
  return count(probe, 1);
}

describe('the dead screen over the death camera (Task 18d)', () => {
  it('does not dim (the camera darkened the view) and shows no text while the camera runs', () => {
    const fb = frame();
    drawScreen(fb, dead(), { deathCam: { textVisible: false } });
    expect(count(fb, VIEW_GREY)).toBe(SCREEN_W * VIEW_H);
    expect(count(fb, HUD_GREY)).toBe(SCREEN_W * (SCREEN_H - VIEW_H));
  });

  it('then draws the death line, still without dimming', () => {
    const fb = frame();
    drawScreen(fb, dead(), { deathCam: { textVisible: true } });
    expect(count(fb, TEXT_INK)).toBe(textPixels());
    expect(count(fb, VIEW_GREY)).toBeGreaterThan(SCREEN_W * VIEW_H - 2 * textPixels());
    expect(count(fb, HUD_GREY)).toBe(SCREEN_W * (SCREEN_H - VIEW_H));
  });
});
