import { describe, expect, it } from 'vitest';
import { FP_FULLBRIGHT, FP_H, FP_W, buildFpWeapons } from '../../src/art/fpWeapons';
import { C } from '../../src/art/palette';
import type { Sprite } from '../../src/art/paperdoll';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { SCREEN_H, SCREEN_W, createFramebuffer } from '../../src/render/framebuffer';
import { FIRE_FRAME_TICKS, drawWeaponView, fireWindowFrame } from '../../src/render/weaponView';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';

const ART = buildFpWeapons();
const FIREARMS = ['pistol', 'lmg', 'hmg'] as const;
const SKIN: readonly number[] = [C.skin, C.skinLight, C.skinShadow, C.skinDeep];
const NO_BOB = { dx: 0, dy: 0 };

function count(s: Sprite, pred: (x: number, y: number, v: number) => boolean): number {
  let n = 0;
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) if (pred(x, y, s.px[y * s.w + x]!)) n++;
  return n;
}

function recoverOf(id: (typeof FIREARMS)[number]): Sprite {
  const { recover } = ART[id];
  if (!recover) throw new Error(`${id} has no recovery frame`);
  return recover;
}

describe('first-person weapon art (Task 15c)', () => {
  it('every firearm has a recovery frame without a flash, distinct from idle and fire; the knife has none', () => {
    for (const id of FIREARMS) {
      const r = recoverOf(id);
      expect(r.w).toBe(FP_W);
      expect(r.h).toBe(FP_H);
      expect(r.px.some((v) => FP_FULLBRIGHT.includes(v))).toBe(false);
      expect(r.px.some((v, i) => v !== ART[id].idle.px[i])).toBe(true);
      expect(r.px.some((v, i) => v !== ART[id].fire.px[i] && !FP_FULLBRIGHT.includes(ART[id].fire.px[i]!))).toBe(true);
    }
    expect(ART.knife.recover).toBeUndefined();
  });

  it('the recovery frame stays inside the sprite box and reaches the bottom row', () => {
    for (const id of FIREARMS) {
      const r = recoverOf(id);
      for (let y = 0; y < FP_H; y++) {
        expect(r.px[y * FP_W]).toBe(0);
        expect(r.px[y * FP_W + FP_W - 1]).toBe(0);
      }
      for (let x = 0; x < FP_W; x++) expect(r.px[x]).toBe(0);
      expect(count(r, (_x, y, v) => y === FP_H - 1 && v !== 0)).toBeGreaterThan(0);
    }
  });

  it('the fire window shows the flash frame first, then the recovery frame', () => {
    for (const id of FIREARMS) {
      for (let since = 1; since <= FIRE_FRAME_TICKS; since++) {
        const expected = since <= FIRE_FRAME_TICKS / 2 ? ART[id].fire : recoverOf(id);
        expect(fireWindowFrame(ART[id], since)).toBe(expected);
      }
    }
    for (let since = 1; since <= FIRE_FRAME_TICKS; since++) expect(fireWindowFrame(ART.knife, since)).toBe(ART.knife.fire);
  });

  it('drawWeaponView draws the recovery frame late in the fire window, lit like an idle frame', () => {
    const world = () => createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT);
    for (const id of FIREARMS) {
      const late = world();
      late.player.current = id;
      late.player.lastShotWeapon = id;
      late.player.lastShotTick = late.tick - FIRE_FRAME_TICKS;
      const a = createFramebuffer(SCREEN_W, SCREEN_H);
      drawWeaponView(a, late, ART, [0.4, 0.4, 0.4], NO_BOB);
      // The same picture as a weapon whose idle frame is the recovery frame, with no shot fired.
      const rest = world();
      rest.player.current = id;
      const b = createFramebuffer(SCREEN_W, SCREEN_H);
      drawWeaponView(b, rest, { ...ART, [id]: { ...ART[id], idle: recoverOf(id) } }, [0.4, 0.4, 0.4], NO_BOB);
      expect(Array.from(a.rgb)).toEqual(Array.from(b.rgb));
    }
  });

  it('hands are shaded in at least three skin tones on every weapon', () => {
    for (const id of ['knife', ...FIREARMS] as const) {
      for (const f of [ART[id].idle, ART[id].fire]) {
        const tones = SKIN.filter((t) => f.px.includes(t));
        expect(tones.length).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('long guns: the support hand and its sleeve are there in every frame, left of the breech', () => {
    for (const id of ['lmg', 'hmg'] as const) {
      const { axis, muzzle } = ART[id];
      if (!axis || !muzzle) throw new Error(`${id} has no aim data`);
      for (const f of [ART[id].idle, ART[id].fire, recoverOf(id)]) {
        const left = (x: number) => x < axis.breech.x - 2 && x > muzzle.x;
        expect(count(f, (x, _y, v) => left(x) && SKIN.includes(v))).toBeGreaterThanOrEqual(10);
        // The sleeve runs off the bottom edge on that side.
        expect(count(f, (x, y, v) => y === FP_H - 1 && x < axis.breech.x - 2 && v === C.belt)).toBeGreaterThanOrEqual(4);
        // The hand is under the forend, not on top of the barrel: no skin above the barrel's top line.
        const slope = (axis.breech.y - axis.muzzle.y) / (axis.breech.x - axis.muzzle.x);
        expect(count(f, (x, y, v) => left(x) && SKIN.includes(v) && y < axis.muzzle.y + slope * (x - axis.muzzle.x) - 1)).toBe(0);
      }
    }
  });

  it('the hmg belt shows separate rounds: one-pixel brass bars with gaps between them', () => {
    const { idle } = ART.hmg;
    // The column with the most brass runs down the belt.
    let best = 0;
    let bx = 0;
    for (let x = 0; x < FP_W; x++) {
      const n = count(idle, (px, _y, v) => px === x && v === C.buckle);
      if (n > best) {
        best = n;
        bx = x;
      }
    }
    let runs = 0;
    let longest = 0;
    let run = 0;
    for (let y = 0; y < FP_H; y++) {
      if (idle.px[y * FP_W + bx] === C.buckle) {
        run++;
        if (run === 1) runs++;
        longest = Math.max(longest, run);
      } else {
        run = 0;
      }
    }
    expect(runs).toBeGreaterThanOrEqual(6);
    expect(longest).toBe(1);
  });

  it('only the hmg carries brass, and it has no wood on the gun', () => {
    expect(count(ART.hmg.idle, (_x, _y, v) => v === C.wood)).toBe(0);
    for (const id of ['knife', 'pistol', 'lmg'] as const) {
      expect(count(ART[id].idle, (_x, _y, v) => v === C.buckle || v === C.brass || v === C.brassDark)).toBe(0);
    }
  });
});
