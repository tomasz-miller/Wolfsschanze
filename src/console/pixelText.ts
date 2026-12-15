import { GLYPH_ADVANCE, GLYPH_H, drawText, textWidth } from '../render/font';
import { createFramebuffer } from '../render/framebuffer';
import { abgrFromCss } from './colors';

/** RGBA pixels of one line of text in the game's 5x7 font, one image pixel per font pixel. */
export interface PixelImage {
  width: number;
  height: number;
  /** RGBA bytes, width*height*4, alpha 0 where no glyph pixel is set (ImageData layout). */
  data: Uint8ClampedArray;
}

/** The widest a pixel-text canvas may be drawn on the page, in CSS pixels (image width times scale). */
export const PIXEL_MAX_WIDTH = 4096;

/**
 * `text` drawn with the game's `drawText` in `abgr` at scale 1 on a transparent background, GLYPH_H + 1 rows high so
 * descenders fit. An empty string gives a 1x1 transparent image. The browser scales it up with CSS (pixelated) by
 * `scale`; the text is clipped to the characters that fit in PIXEL_MAX_WIDTH at that scale.
 */
export function pixelImage(full: string, abgr: number, scale = 1): PixelImage {
  const s = Math.max(1, scale);
  // textWidth(n chars) = 6n - 1, so n chars fit when (6n - 1) * s <= PIXEL_MAX_WIDTH.
  const fits = Math.floor((PIXEL_MAX_WIDTH / s + 1) / GLYPH_ADVANCE);
  const text = full.length > fits ? full.slice(0, fits) : full;
  const width = Math.max(1, textWidth(text));
  const height = text.length === 0 ? 1 : GLYPH_H + 1;
  const fb = createFramebuffer(width, height);
  drawText(fb, 0, 0, text, abgr);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < fb.out.length; i++) {
    const v = fb.out[i]!;
    data[i * 4] = v & 255;
    data[i * 4 + 1] = (v >>> 8) & 255;
    data[i * 4 + 2] = (v >>> 16) & 255;
    data[i * 4 + 3] = v >>> 24;
  }
  return { width, height, data };
}

const cache = new Map<string, PixelImage>();
const CACHE_MAX = 500;

/**
 * Draws every `<canvas data-pixel>` under `root`: the text of `data-pixel` in `data-color` (a cssColor string), at
 * `data-scale` CSS pixels per font pixel (1..16). Images are cached by colour, scale and text. The DOM is rebuilt on every
 * render, so main.ts runs this after each one.
 */
export function drawPixelCanvases(root: ParentNode): void {
  for (const el of root.querySelectorAll<HTMLCanvasElement>('canvas[data-pixel]')) {
    // One canvas that fails to draw must not leave the rest blank.
    try {
      drawPixelCanvas(el);
    } catch (e) {
      console.error('console: pixel text failed', e);
    }
  }
}

function drawPixelCanvas(el: HTMLCanvasElement): void {
  const text = el.dataset['pixel'] ?? '';
  const color = el.dataset['color'] ?? '';
  const scale = Math.max(1, Math.min(16, Math.round(Number(el.dataset['scale']) || 1)));
  const key = `${color}\u0000${scale}\u0000${text}`;
  let img = cache.get(key);
  if (!img) {
    img = pixelImage(text, abgrFromCss(color), scale);
    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(key, img);
  }
  el.width = img.width;
  el.height = img.height;
  el.style.width = `${img.width * scale}px`;
  el.style.height = `${img.height * scale}px`;
  const ctx = el.getContext('2d');
  if (!ctx) return;
  const data = new ImageData(img.width, img.height);
  data.data.set(img.data);
  ctx.putImageData(data, 0, 0);
}
