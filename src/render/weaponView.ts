import { FP_FULLBRIGHT } from '../art/fpWeapons';
import type { FpWeaponArt } from '../art/fpWeapons';
import { PALETTE } from '../art/palette';
import type { Sprite } from '../art/paperdoll';
import type { WeaponId, World } from '../sim/types';
import { VIEW_H } from './framebuffer';
import type { Framebuffer } from './framebuffer';
import { NOIR } from './lighting';

/** Screen pixels per weapon sprite pixel. */
export const FP_SCALE = 2;
/** Ticks the fire/attack frame stays up after an attack. */
export const FIRE_FRAME_TICKS = 4;
/** Distance (tiles) of one bob half-cycle; matches the audio layer's footstep distance. */
const BOB_STEP = 0.55;
const BOB_X = 5;
const BOB_Y = 4;
/** A frame that moves the player farther than this is a teleport or restart, not walking. */
const MAX_FRAME_MOVE = 1;
/** The bob keeps swinging this long after the last movement, so sim-less render frames do not jitter it. */
const MOVE_HOLD = 0.15;
/** How fast (per second) the bob amplitude eases towards walking/standing. */
const BOB_EASE = 8;
/**
 * Brightest light the weapon takes from the floor (largest channel). The floor right under a muzzle flash reaches ~3.4,
 * which would bleach the gun white; the fire frame gets FIRE_LIGHT_GAIN/FIRE_LIGHT_ADD on top instead.
 */
const WEAPON_LIGHT_MAX = 1.0;
const FIRE_LIGHT_GAIN = 1.3;
const FIRE_LIGHT_ADD = 0.08;
/** Fullbright muzzle-flash colours are emitted at this linear level so they read hot after the tonemap. */
const FLASH_GAIN = 2;
/** Camera distance written to pixDist for weapon pixels (right in front of the eye). */
const WEAPON_DIST = 0.3;

const FULLBRIGHT = new Uint8Array(PALETTE.length);
for (const i of FP_FULLBRIGHT) FULLBRIGHT[i] = 1;
const PAL = PALETTE.map((c) => [c[0] / 255, c[1] / 255, c[2] / 255] as const);

/** Render-side bob state (not part of the simulation): distance walked and a smoothed sway amplitude. */
export class WeaponBob {
  private lastX = NaN;
  private lastY = NaN;
  private lastT = NaN;
  private lastMoveT = -Infinity;
  private travelled = 0;
  private amp = 0;

  /** Feeds the player position at render time `t` (seconds); returns the sway offset in screen pixels. */
  update(x: number, y: number, t: number): { dx: number; dy: number } {
    const moved = Number.isNaN(this.lastX) ? 0 : Math.hypot(x - this.lastX, y - this.lastY);
    const dt = Number.isNaN(this.lastT) ? 0 : Math.max(0, t - this.lastT);
    this.lastX = x;
    this.lastY = y;
    this.lastT = t;
    if (moved > 1e-6 && moved < MAX_FRAME_MOVE) {
      this.travelled += moved;
      this.lastMoveT = t;
    }
    const target = t - this.lastMoveT < MOVE_HOLD ? 1 : 0;
    this.amp += (target - this.amp) * Math.min(1, dt * BOB_EASE);
    const phase = (this.travelled / BOB_STEP) * Math.PI;
    return { dx: Math.sin(phase) * BOB_X * this.amp, dy: Math.abs(Math.sin(phase)) * BOB_Y * this.amp };
  }
}

/** Fire frame for FIRE_FRAME_TICKS ticks after the attack tick (the sim has advanced `tick` past it). */
export function isFireFrame(world: World): boolean {
  const since = world.tick - world.player.lastShotTick;
  return since >= 1 && since <= FIRE_FRAME_TICKS;
}

/**
 * The frame of a weapon to show `since` ticks after its last attack: the fire frame (flash and full recoil) for the
 * first half of the fire window, then the recovery frame if the weapon has one, otherwise the fire frame throughout.
 */
export function fireWindowFrame(frames: FpWeaponArt[WeaponId], since: number): Sprite {
  return since > FIRE_FRAME_TICKS / 2 && frames.recover ? frames.recover : frames.fire;
}

/**
 * Draws the current weapon bottom-centred in the view rows, scaled by FP_SCALE (the sprite is as wide as the view),
 * after fog and glows so it is never fogged. All frames share the placement, so recoil is drawn in the sprite; the firearm art relies on this
 * placement to point its barrel at the crosshair (see AIM_X/AIM_Y in art/fpWeapons.ts). Lit by `light` (the floor
 * light at the player, kept within NOIR.minSprite..WEAPON_LIGHT_MAX, a bit brighter on a firearm's flash frame);
 * muzzle-flash colours are unlit and emitted at FLASH_GAIN. Once the player is dead the weapon shows its idle frame
 * (it falls with the death camera; 18d fix 1).
 */
export function drawWeaponView(
  fb: Framebuffer,
  world: World,
  art: FpWeaponArt,
  light: readonly [number, number, number],
  bob: { dx: number; dy: number },
): void {
  const fire = world.status !== 'dead' && isFireFrame(world);
  // During the fire window show the weapon that attacked (the last bullet already switched `current` to the knife).
  const id = fire ? world.player.lastShotWeapon : world.player.current;
  const sprite: Sprite = fire ? fireWindowFrame(art[id], world.tick - world.player.lastShotTick) : art[id].idle;
  // Only the flash frame is lit by the flash.
  const boost = fire && sprite === art[id].fire && id !== 'knife';
  const peak = Math.max(light[0], light[1], light[2]);
  const k = peak > WEAPON_LIGHT_MAX ? WEAPON_LIGHT_MAX / peak : 1;
  const lit = light.map((l) => {
    const v = Math.max(l * k, NOIR.minSprite);
    return boost ? v * FIRE_LIGHT_GAIN + FIRE_LIGHT_ADD : v;
  });
  const lr = lit[0]!;
  const lg = lit[1]!;
  const lb = lit[2]!;

  const { w, rgb, pixDist } = fb;
  const left = Math.round((w - sprite.w * FP_SCALE) / 2 + bob.dx);
  const top = Math.round(VIEW_H - sprite.h * FP_SCALE + bob.dy);
  for (let sy = 0; sy < sprite.h; sy++) {
    for (let sx = 0; sx < sprite.w; sx++) {
      const idx = sprite.px[sy * sprite.w + sx]!;
      if (idx === 0) continue;
      const c = PAL[idx]!;
      const full = FULLBRIGHT[idx] === 1;
      const r = full ? c[0] * FLASH_GAIN : c[0] * lr;
      const g = full ? c[1] * FLASH_GAIN : c[1] * lg;
      const b = full ? c[2] * FLASH_GAIN : c[2] * lb;
      for (let j = 0; j < FP_SCALE; j++) {
        const y = top + sy * FP_SCALE + j;
        if (y < 0 || y >= VIEW_H) continue;
        for (let i = 0; i < FP_SCALE; i++) {
          const x = left + sx * FP_SCALE + i;
          if (x < 0 || x >= w) continue;
          const p = y * w + x;
          pixDist[p] = WEAPON_DIST;
          rgb[p * 3] = r;
          rgb[p * 3 + 1] = g;
          rgb[p * 3 + 2] = b;
        }
      }
    }
  }
}
