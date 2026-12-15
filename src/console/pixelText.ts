import { GLYPH_H, drawText, textWidth } from '../render/font';
import { createFramebuffer } from '../render/framebuffer';
import { abgrFromCss } from './colors';

/** RGBA pixels of one line of text in the game's 5x7 font, one image pixel per font pixel. */
export interface PixelImage {
  width: number;
  height: number;
  /** RGBA bytes, width*height*4, alpha 0 where no glyph pixel is set (ImageData layout). */
  data: Uint8ClampedArray;
}

/**
 * `text` drawn with the game's `drawText` in `abgr` at scale 1 on a transparent background, GLYPH_H + 1 rows high so
 * descenders fit. An empty string gives a 1x1 transparent image. The browser scales it up with CSS (pixelated).
 */
export function pixelImage(text: string, abgr: number): PixelImage {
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
 * `data-scale` CSS pixels per font pixel (1..16). Images are cached by colour and text. The DOM is rebuilt on every
 * render, so main.ts runs this after each one.
 */
export function drawPixelCanvases(root: ParentNode): void {
  for (const el of root.querySelectorAll<HTMLCanvasElement>('canvas[data-pixel]')) {
    const text = el.dataset['pixel'] ?? '';
    const color = el.dataset['color'] ?? '';
    const scale = Math.max(1, Math.min(16, Math.round(Number(el.dataset['scale']) || 1)));
    const key = `${color}\u0000${text}`;
    let img = cache.get(key);
    if (!img) {
      img = pixelImage(text, abgrFromCss(color));
      if (cache.size >= CACHE_MAX) cache.clear();
      cache.set(key, img);
    }
    el.width = img.width;
    el.height = img.height;
    el.style.width = `${img.width * scale}px`;
    el.style.height = `${img.height * scale}px`;
    const ctx = el.getContext('2d');
    if (!ctx) continue;
    const data = new ImageData(img.width, img.height);
    data.data.set(img.data);
    ctx.putImageData(data, 0, 0);
  }
}
