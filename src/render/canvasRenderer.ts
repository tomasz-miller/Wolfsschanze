import type { World } from '../sim/types';
import { HUD_H, SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from './framebuffer';
import type { Framebuffer } from './framebuffer';
import { drawWorldGeometry, unlitShade } from './raycast';
import { buildTextures } from './textures';

export interface Renderer {
  render(world: World, timeSec: number): void;
}

/** Linear [0,1] -> sRGB byte, 4096 steps; avoids Math.pow per pixel. */
const LUT_SIZE = 4096;
const SRGB_LUT = new Uint8Array(LUT_SIZE + 1);
for (let i = 0; i <= LUT_SIZE; i++) {
  const c = i / LUT_SIZE;
  const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  SRGB_LUT[i] = Math.round(Math.min(1, Math.max(0, s)) * 255);
}

const HUD_PLACEHOLDER = 0xff1a1414; // ABGR
const HUD_START = VIEW_H * SCREEN_W;

export class CanvasRenderer implements Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly fb: Framebuffer;
  private readonly tex = buildTextures(1);
  private readonly image: ImageData;

  constructor(canvas: HTMLCanvasElement) {
    canvas.width = SCREEN_W;
    canvas.height = SCREEN_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas not supported');
    ctx.imageSmoothingEnabled = false;
    this.ctx = ctx;
    this.fb = createFramebuffer(SCREEN_W, SCREEN_H);
    const bytes = new Uint8ClampedArray(
      this.fb.out.buffer as ArrayBuffer,
      this.fb.out.byteOffset,
      this.fb.out.byteLength,
    );
    this.image = new ImageData(bytes, SCREEN_W, SCREEN_H);
  }

  render(world: World, _timeSec: number): void {
    const { fb } = this;
    drawWorldGeometry(fb, world, this.tex, unlitShade);
    const { rgb, out } = fb;
    const n = HUD_START;
    for (let i = 0, j = 0; i < n; i++, j += 3) {
      const r = SRGB_LUT[(Math.min(1, Math.max(0, rgb[j] as number)) * LUT_SIZE + 0.5) | 0] as number;
      const g = SRGB_LUT[(Math.min(1, Math.max(0, rgb[j + 1] as number)) * LUT_SIZE + 0.5) | 0] as number;
      const b = SRGB_LUT[(Math.min(1, Math.max(0, rgb[j + 2] as number)) * LUT_SIZE + 0.5) | 0] as number;
      out[i] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
    }
    out.fill(HUD_PLACEHOLDER, HUD_START, HUD_START + HUD_H * SCREEN_W);
    this.ctx.putImageData(this.image, 0, 0);
  }
}
