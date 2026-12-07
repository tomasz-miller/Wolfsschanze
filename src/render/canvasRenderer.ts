import { buildFpWeapons } from '../art/fpWeapons';
import type { FpWeaponArt } from '../art/fpWeapons';
import { buildDecor } from '../art/decor';
import { buildEnemyArt } from '../art/enemies';
import { buildItems } from '../art/items';
import type { ParsedLevel } from '../level/parse';
import type { World } from '../sim/types';
import { bakeLighting } from './bake';
import type { Baked } from './bake';
import { drawCrosshair } from './crosshair';
import type { HitMark } from './crosshair';
import { drawLampFixtures } from './fixtures';
import { SCREEN_H, SCREEN_W, createFramebuffer } from './framebuffer';
import type { Framebuffer } from './framebuffer';
import { applyFogPass, drawLampGlows, frameLights, makeShade, scatterLights } from './lighting';
import type { DynLight } from './lighting';
import { drawHud } from './hud';
import type { MessageTracker } from './messages';
import { postProcess } from './post';
import { cameraFromPlayer, drawWorldGeometry } from './raycast';
import { drawSprites, floorLightSampler, worldSpriteDraws } from './sprites';
import type { SpriteArt } from './sprites';
import { buildTextures } from './textures';
import { WeaponBob, drawWeaponView } from './weaponView';

export interface Renderer {
  render(
    world: World,
    timeSec: number,
    dyn?: readonly DynLight[],
    hit?: HitMark | null,
    messages?: MessageTracker | null,
    wince?: boolean,
    overlay?: (fb: Framebuffer) => void,
  ): void;
  /** Shows `draw` over the last world frame (`frozen`) or over a frame `draw` clears itself. */
  present(draw: (fb: Framebuffer) => void, frozen: boolean): void;
}

/** First-person weapon for renderView: its sprites and the renderer-owned bob state. */
export interface WeaponViewInput {
  art: FpWeaponArt;
  bob: WeaponBob;
}

/** Crosshair for renderView: the hit confirm to show on it, if any. */
export interface CrosshairInput {
  hit: HitMark | null;
}

/**
 * The world part of a frame: geometry+shading -> sprites (enemies, pickups and decor in one list) -> lamp fixtures -> fog -> lamp glows -> weapon view -> tonemap/dither/pack
 * -> crosshair (view rows only). Without `weapon` no weapon is drawn; without `crosshair` no crosshair.
 */
export function renderView(
  fb: Framebuffer,
  world: World,
  tex: ReturnType<typeof buildTextures>,
  baked: Baked,
  timeSec: number,
  dyn: readonly DynLight[],
  gamma: number,
  art: SpriteArt,
  weapon?: WeaponViewInput,
  crosshair?: CrosshairInput,
): void {
  const shade = makeShade(world, baked, dyn, timeSec);
  drawWorldGeometry(fb, world, tex, shade);
  const cam = cameraFromPlayer(world.player);
  const sampleLight = floorLightSampler(shade);
  drawSprites(fb, worldSpriteDraws(world, cam, art), cam, sampleLight);
  const frame = frameLights(world, baked, timeSec);
  drawLampFixtures(fb, cam, baked.lights, frame, sampleLight);
  applyFogPass(fb, cam, scatterLights(cam, baked, frame, world.level.width));
  drawLampGlows(fb, cam, frame);
  if (weapon) {
    const { pos } = world.player;
    drawWeaponView(fb, world, weapon.art, sampleLight(pos.x, pos.y), weapon.bob.update(pos.x, pos.y, timeSec));
  }
  postProcess(fb, gamma);
  // After the pack: drawn straight into the output for the weapon in hand, so it stays crisp.
  if (crosshair) drawCrosshair(fb, world.player.current, crosshair.hit);
}

export class CanvasRenderer implements Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly fb: Framebuffer;
  private readonly tex = buildTextures(1);
  private readonly art: SpriteArt = { ...buildEnemyArt(), items: buildItems(), decor: buildDecor() };
  private readonly weapon: WeaponViewInput = { art: buildFpWeapons(), bob: new WeaponBob() };
  private readonly image: ImageData;
  /** The last world frame without its overlay, for the screens drawn over a frozen frame. */
  private readonly frozen: Uint32Array;
  private bakedFor: { level: ParsedLevel; baked: Baked } | null = null;
  /** Brightness exponent for postProcess (1 = neutral); the Brightness option sets it. */
  gamma = 1;
  /** Draws the crosshair (and its hit confirm) when true; an options toggle sets it later. */
  crosshair = true;
  /** Reused every frame, so render allocates nothing for the crosshair. */
  private readonly crosshairInput: CrosshairInput = { hit: null };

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
    this.frozen = new Uint32Array(this.fb.out.length);
  }

  /** Bakes lazily and caches the result per ParsedLevel reference. */
  private bake(level: ParsedLevel): Baked {
    if (this.bakedFor?.level !== level) this.bakedFor = { level, baked: bakeLighting(level) };
    return this.bakedFor.baked;
  }

  /**
   * The view, then the HUD and the current message, both in fixed colours straight into the packed output. `wince`
   * shows the portrait's wince frame (the player was just hit). The frame is kept for `present`, then `overlay` (a
   * screen line, the dev frame time) is drawn over it.
   */
  render(
    world: World,
    timeSec: number,
    dyn: readonly DynLight[] = [],
    hit: HitMark | null = null,
    messages: MessageTracker | null = null,
    wince = false,
    overlay?: (fb: Framebuffer) => void,
  ): void {
    const { fb } = this;
    this.crosshairInput.hit = hit;
    const crosshair = this.crosshair ? this.crosshairInput : undefined;
    renderView(fb, world, this.tex, this.bake(world.level), timeSec, dyn, this.gamma, this.art, this.weapon, crosshair);
    drawHud(fb, world.player, wince);
    messages?.draw(fb, timeSec);
    this.frozen.set(fb.out);
    overlay?.(fb);
    this.ctx.putImageData(this.image, 0, 0);
  }

  present(draw: (fb: Framebuffer) => void, frozen: boolean): void {
    if (frozen) this.fb.out.set(this.frozen);
    draw(this.fb);
    this.ctx.putImageData(this.image, 0, 0);
  }
}
