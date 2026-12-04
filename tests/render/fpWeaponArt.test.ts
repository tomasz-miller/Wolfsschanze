import { describe, expect, it } from 'vitest';
import { FP_FULLBRIGHT, FP_H, FP_W, buildFpWeapons } from '../../src/art/fpWeapons';
import { C } from '../../src/art/palette';
import type { Sprite } from '../../src/art/paperdoll';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { SCREEN_H, SCREEN_W, createFramebuffer } from '../../src/render/framebuffer';
import { FIRE_FRAME_TICKS, FP_SCALE, drawWeaponView, fireWindowFrame } from '../../src/render/weaponView';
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

describe('first-person weapon art, fix round 1 (long guns in profile)', () => {
  const METAL: readonly number[] = [C.metal, C.metalLight, C.metalDark];
  const LONG = ['lmg', 'hmg'] as const;
  const LEFT = (SCREEN_W - FP_W * FP_SCALE) / 2;

  function aimOf(id: (typeof FIREARMS)[number]) {
    const { axis, muzzle, topEdge } = ART[id];
    if (!axis || !muzzle || !topEdge) throw new Error(`${id} has no aim data`);
    return { axis, muzzle, topEdge };
  }

  function box(s: Sprite, pred: (v: number, x: number, y: number) => boolean) {
    let x0 = s.w;
    let x1 = -1;
    let y0 = s.h;
    let y1 = -1;
    let n = 0;
    for (let y = 0; y < s.h; y++) {
      for (let x = 0; x < s.w; x++) {
        if (!pred(s.px[y * s.w + x]!, x, y)) continue;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
        n++;
      }
    }
    return { x0, x1, y0, y1, n };
  }

  /** FNV-1a over every opaque pixel as (screen x, sprite row, palette index). */
  function screenHash(s: Sprite): number {
    let h = 0x811c9dc5;
    for (let y = 0; y < s.h; y++) {
      for (let x = 0; x < s.w; x++) {
        const v = s.px[y * s.w + x]!;
        if (v === 0) continue;
        const sx = LEFT + x * FP_SCALE;
        for (const b of [sx & 255, sx >> 8, y, v]) {
          h ^= b;
          h = Math.imul(h, 0x01000193) >>> 0;
        }
      }
    }
    return h;
  }

  it('knife and pistol are where they were on screen, pixel for pixel (hashes taken from the approved 44bd4f2 art)', () => {
    expect(screenHash(ART.knife.idle)).toBe(3012585750);
    expect(screenHash(ART.knife.fire)).toBe(2540950962);
    expect(screenHash(ART.pistol.idle)).toBe(2883768735);
    expect(screenHash(ART.pistol.fire)).toBe(946540088);
    expect(screenHash(recoverOf('pistol'))).toBe(1292236577);
  });

  it('the sprite is exactly as wide as the view', () => {
    expect(FP_W * FP_SCALE).toBe(SCREEN_W);
  });

  it('the long guns are big on screen: gun metal spans 1.5 times what it did (31 and 39 sprite px) or more', () => {
    const span = (s: Sprite) => {
      const b = box(s, (v) => METAL.includes(v));
      return b.x1 - b.x0;
    };
    expect(span(ART.lmg.idle)).toBeGreaterThanOrEqual(31 * 1.5);
    expect(span(ART.hmg.idle)).toBeGreaterThanOrEqual(39 * 1.5);
    // From the muzzle to the butt each covers more than a third of the view width.
    for (const id of LONG) {
      const b = box(ART[id].idle, (v) => v !== 0 && !SKIN.includes(v) && v !== C.belt);
      expect((b.x1 - b.x0) * FP_SCALE).toBeGreaterThan(SCREEN_W / 3);
    }
  });

  it('the long guns lie flat: their top line falls 1 px in 3, flatter than the old 1 in 2 and 2 in 5', () => {
    for (const id of LONG) {
      const { axis } = aimOf(id);
      const slope = (axis.breech.y - axis.muzzle.y) / (axis.breech.x - axis.muzzle.x);
      expect(slope).toBeCloseTo(1 / 3, 5);
    }
  });

  it('long guns: the support hand is a whole hand under the forend, with a wrist, a cuff and a sleeve below it', () => {
    for (const id of LONG) {
      const { axis, muzzle } = aimOf(id);
      const slope = (axis.breech.y - axis.muzzle.y) / (axis.breech.x - axis.muzzle.x);
      const lineY = (x: number) => axis.muzzle.y + slope * (x - axis.muzzle.x);
      for (const f of [ART[id].idle, ART[id].fire, recoverOf(id)]) {
        // The right hand is on the grip, right of the breech point; everything left of it is the support hand.
        const hand = box(f, (v, x) => SKIN.includes(v) && x > muzzle.x && x < axis.breech.x);
        expect(hand.n).toBeGreaterThanOrEqual(55);
        expect(hand.x1 - hand.x0 + 1).toBeGreaterThanOrEqual(9);
        expect(hand.y1 - hand.y0 + 1).toBeGreaterThanOrEqual(9);
        // Under the top line, and well behind the muzzle.
        expect(hand.y0).toBeGreaterThan(lineY(hand.x0));
        expect(hand.x0 - muzzle.x).toBeGreaterThanOrEqual(10);
        // Four tones: lit knuckles, mid, shadow and the creases between the fingers.
        for (const tone of SKIN) expect(box(f, (v, x) => v === tone && x >= hand.x0 && x <= hand.x1).n).toBeGreaterThan(0);
        // The wrist runs into the knitted cuff and the cuff into the sleeve: both lie under the hand, in its columns.
        const under = (x: number, y: number) => x >= hand.x0 - 2 && x <= hand.x1 && y > hand.y0;
        const cuff = box(f, (v, x, y) => (v === C.smock || v === C.smockDark) && under(x, y));
        const sleeve = box(f, (v, x, y) => v === C.belt && under(x, y));
        expect(cuff.n).toBeGreaterThanOrEqual(10);
        expect(sleeve.n).toBeGreaterThanOrEqual(40);
        expect(cuff.y0).toBeLessThanOrEqual(hand.y1 + 1);
        expect(sleeve.y0).toBeLessThanOrEqual(cuff.y1 + 1);
        expect(sleeve.y1).toBe(FP_H - 1);
      }
    }
  });

  it('the lmg has its magazine below the receiver and nothing but sights above the barrel line', () => {
    const { axis, muzzle } = aimOf('lmg');
    const slope = (axis.breech.y - axis.muzzle.y) / (axis.breech.x - axis.muzzle.x);
    const lineY = (x: number) => axis.muzzle.y + slope * (x - axis.muzzle.x);
    const { idle } = ART.lmg;
    // No box magazine standing on top: nothing rises more than a sight's height over the line.
    const above = box(idle, (v, x, y) => v !== 0 && x > muzzle.x && lineY(x) - y > 6);
    expect(above.n).toBe(0);
    // The magazine: a run of gun pixels going down from the receiver, far longer than the receiver is high, in the
    // columns just ahead of the breech point, ending above the bottom edge.
    const GUN: readonly number[] = [...METAL, C.bootsLight, C.coatLight];
    let deepest = 0;
    for (let x = Math.floor(axis.breech.x) - 12; x < Math.floor(axis.breech.x); x++) {
      const col = box(idle, (v, px) => px === x && GUN.includes(v));
      deepest = Math.max(deepest, col.y1 - lineY(x));
    }
    expect(deepest).toBeGreaterThanOrEqual(16);
    expect(lineY(axis.breech.x) + deepest).toBeLessThan(FP_H - 1);
  });

  it('the hmg shows a row of five or more cooling slots in its jacket, and its stock is not wood', () => {
    const { idle } = ART.hmg;
    const { axis, muzzle } = aimOf('hmg');
    // A slot is a dark run 2 or 3 pixels long with gun metal at both ends, between the muzzle and the breech point.
    let slots = 0;
    for (let y = 0; y < FP_H; y++) {
      let run = 0;
      for (let x = Math.ceil(muzzle.x); x <= axis.breech.x; x++) {
        const v = idle.px[y * FP_W + x]!;
        if (v === C.outline && METAL.includes(idle.px[y * FP_W + x - run - 1]!)) {
          run++;
        } else {
          if ((run === 2 || run === 3) && METAL.includes(v) && idle.px[(y + 1) * FP_W + x - 1] === C.outline) slots++;
          run = 0;
        }
      }
    }
    expect(slots).toBeGreaterThanOrEqual(5);
    expect(box(idle, (v) => v === C.wood || v === C.woodDark).n).toBe(0);
  });
});
