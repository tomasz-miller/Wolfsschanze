import { SCREEN_H, SCREEN_W } from '../render/framebuffer';

export interface Viewport {
  cssW: number;
  cssH: number;
  scale: number;
}

/**
 * Largest 320:184 (40:23) canvas that fits the window. The scale is an integer number of
 * DEVICE pixels per game pixel when that is >= 2 (crisp, no blur); below that it
 * falls back to a fractional scale.
 */
export function computeViewport(winW: number, winH: number, dpr: number): Viewport {
  const ratio = dpr > 0 ? dpr : 1;
  const fit = Math.min((winW * ratio) / SCREEN_W, (winH * ratio) / SCREEN_H);
  const whole = Math.floor(fit);
  const scale = whole >= 2 ? whole : Math.max(fit, 0);
  return { cssW: (SCREEN_W * scale) / ratio, cssH: (SCREEN_H * scale) / ratio, scale };
}
