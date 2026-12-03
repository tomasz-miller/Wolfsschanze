import type { ParsedLevel } from '../level/parse';
import type { World } from '../sim/types';
import { bakeLighting } from './bake';
import type { Baked } from './bake';
import { HUD_H, SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from './framebuffer';
import type { Framebuffer } from './framebuffer';
import { applyFogPass, drawLampGlows, frameLights, makeShade, scatterLights } from './lighting';
import type { DynLight } from './lighting';
import { postProcess } from './post';
import { cameraFromPlayer, drawWorldGeometry } from './raycast';
import { buildTextures } from './textures';

export interface Renderer {
  render(world: World, timeSec: number, dyn?: readonly DynLight[]): void;
}

/** The world part of a frame: geometry+shading -> fog -> lamp glows -> tonemap/dither/pack (view rows only). */
export function renderView(
  fb: Framebuffer,
  world: World,
  tex: ReturnType<typeof buildTextures>,
  baked: Baked,
  timeSec: number,
  dyn: readonly DynLight[],
  gamma: number,
): void {
  drawWorldGeometry(fb, world, tex, makeShade(world, baked, dyn, timeSec));
  const cam = cameraFromPlayer(world.player);
  const frame = frameLights(world, baked, timeSec);
  applyFogPass(fb, cam, scatterLights(cam, baked, frame, world.level.width));
  drawLampGlows(fb, cam, frame);
  postProcess(fb, gamma);
}

const HUD_PLACEHOLDER = 0xff1a1414; // ABGR
const HUD_START = VIEW_H * SCREEN_W;

export class CanvasRenderer implements Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly fb: Framebuffer;
  private readonly tex = buildTextures(1);
  private readonly image: ImageData;
  private bakedFor: { level: ParsedLevel; baked: Baked } | null = null;
  /** Brightness exponent for postProcess (1 = neutral); an options slider sets it later. */
  gamma = 1;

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

  /** Bakes lazily and caches the result per ParsedLevel reference. */
  private bake(level: ParsedLevel): Baked {
    if (this.bakedFor?.level !== level) this.bakedFor = { level, baked: bakeLighting(level) };
    return this.bakedFor.baked;
  }

  render(world: World, timeSec: number, dyn: readonly DynLight[] = []): void {
    const { fb } = this;
    renderView(fb, world, this.tex, this.bake(world.level), timeSec, dyn, this.gamma);
    fb.out.fill(HUD_PLACEHOLDER, HUD_START, HUD_START + HUD_H * SCREEN_W);
    this.ctx.putImageData(this.image, 0, 0);
  }
}
