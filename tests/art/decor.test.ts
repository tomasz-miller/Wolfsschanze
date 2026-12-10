import { describe, expect, it } from 'vitest';
import { DECOR_SIZE, buildDecor, decorFrames } from '../../src/art/decor';
import type { DirectionalDecor } from '../../src/art/decor';
import { C, FLASH_INDICES, PALETTE } from '../../src/art/palette';
import type { DecorSprite } from '../../src/level/types';
import { DECOR_SCALE, GUARD_SCALE } from '../../src/render/sprites';

const KINDS: readonly DecorSprite[] = ['table', 'barrel', 'locker', 'bunk'];
const DIRECTIONAL: readonly DirectionalDecor[] = ['table', 'locker', 'bunk'];
const DECOR = buildDecor();
/** Every sprite of every kind (three views, or the barrel's one), with its name and declared frame size. */
const FRAMES = KINDS.flatMap((k) => decorFrames(DECOR, k).map((f) => ({ ...f, name: `${k} ${f.view}` })));

describe('decor sprites', () => {
  it('has a sprite for every decor kind and nothing else', () => {
    expect(Object.keys(DECOR).sort()).toEqual([...KINDS].sort());
  });

  it('every sprite is non-empty and has the declared frame size', () => {
    for (const { sprite: s, size, name: k } of FRAMES) {
      const [w, h] = size;
      expect([s.w, s.h], k).toEqual([w, h]);
      expect(s.px.length, k).toBe(w * h);
      let opaque = 0;
      for (const p of s.px) if (p !== 0) opaque++;
      expect(opaque, k).toBeGreaterThan((w * h) / 5);
    }
  });

  it('uses only valid palette indices, no muzzle flash colours, and the palette stays within 48 colours', () => {
    expect(PALETTE.length).toBeLessThanOrEqual(48);
    for (const { sprite, name: k } of FRAMES) {
      for (const p of sprite.px) {
        expect(p, k).toBeLessThan(PALETTE.length);
        expect(FLASH_INDICES.includes(p), k).toBe(false);
      }
    }
  });

  it('the drawing stays inside the frame: outlined all round, resting on the bottom row', () => {
    for (const { sprite: s, name: k } of FRAMES) {
      let bottom = 0;
      for (let y = 0; y < s.h; y++) {
        for (let x = 0; x < s.w; x++) {
          const p = s.px[y * s.w + x]!;
          const edge = x === 0 || y === 0 || x === s.w - 1 || y === s.h - 1;
          // Only the outline may touch the frame edge; a body colour there means the drawing was clipped.
          if (edge && p !== 0) expect(p, `${k} at ${x},${y}`).toBe(C.outline);
          if (y === s.h - 1 && p !== 0) bottom++;
        }
      }
      expect(bottom, k).toBeGreaterThan(0);
    }
  });

  it('the left and right frame columns are used, so the frame is not wider than the object', () => {
    for (const { sprite: s, name: k } of FRAMES) {
      let left = 0;
      let right = 0;
      for (let y = 0; y < s.h; y++) {
        if (s.px[y * s.w] !== 0) left++;
        if (s.px[y * s.w + s.w - 1] !== 0) right++;
      }
      expect(left, k).toBeGreaterThan(0);
      expect(right, k).toBeGreaterThan(0);
    }
  });

  it('believable sizes against a 0.9-high guard', () => {
    const h = (k: DecorSprite): number => decorFrames(DECOR, k)[0]!.size[1];
    // Same pixel density as the enemies: 48 px per 0.9 wall heights.
    for (const k of KINDS) expect(DECOR_SCALE[k] / h(k), k).toBeCloseTo(GUARD_SCALE / 48, 6);
    expect(h('table')).toBeLessThan(h('locker'));
    expect(DECOR_SCALE.locker).toBeLessThan(1.0);
    // Locker a bit taller than a man, table about waist high, barrel hip to chest, bunk below the locker.
    expect(DECOR_SCALE.locker).toBeGreaterThan(GUARD_SCALE);
    expect(DECOR_SCALE.table).toBeGreaterThan(0.35 * GUARD_SCALE);
    expect(DECOR_SCALE.table).toBeLessThan(0.6 * GUARD_SCALE);
    expect(DECOR_SCALE.barrel).toBeGreaterThan(0.45 * GUARD_SCALE);
    expect(DECOR_SCALE.barrel).toBeLessThan(0.7 * GUARD_SCALE);
    expect(DECOR_SCALE.bunk).toBeLessThan(DECOR_SCALE.locker);
    // Nothing is wider than a tile (1 wall height wide).
    for (const f of FRAMES) expect((f.size[0] * GUARD_SCALE) / 48, f.name).toBeLessThanOrEqual(1);
  });
});

describe('decor views (R15b2b)', () => {
  const opaque = (px: Uint8Array): number => px.reduce((n, p) => n + (p !== 0 ? 1 : 0), 0);
  const same = (a: { w: number; px: Uint8Array }, b: { w: number; px: Uint8Array }): boolean =>
    a.w === b.w && a.px.length === b.px.length && a.px.every((p, i) => p === b.px[i]);

  it('table, locker and bunk have non-empty front, side and back views; the barrel is one sprite', () => {
    for (const k of DIRECTIONAL) {
      expect(Object.keys(DECOR[k]).sort(), k).toEqual(['back', 'front', 'side']);
      for (const v of ['front', 'side', 'back'] as const) {
        expect(opaque(DECOR[k][v].px), `${k} ${v}`).toBeGreaterThan(0);
        expect([DECOR[k][v].w, DECOR[k][v].h], `${k} ${v}`).toEqual([...DECOR_SIZE[k][v]]);
      }
    }
    expect(DECOR.barrel.px).toBeInstanceOf(Uint8Array);
    expect([DECOR.barrel.w, DECOR.barrel.h]).toEqual([...DECOR_SIZE.barrel]);
    expect(decorFrames(DECOR, 'barrel')).toHaveLength(1);
    for (const k of DIRECTIONAL) expect(decorFrames(DECOR, k).map((f) => f.view), k).toEqual(['front', 'side', 'back']);
  });

  it('all views of one object have the same height', () => {
    for (const k of DIRECTIONAL) {
      expect(DECOR[k].side.h, k).toBe(DECOR[k].front.h);
      expect(DECOR[k].back.h, k).toBe(DECOR[k].front.h);
    }
  });

  it('the side is narrower than the front; the back is as wide as the front', () => {
    // A locker is about half as deep as it is wide; a table's short end is clearly narrower than its long side.
    expect(DECOR.locker.side.w).toBeLessThanOrEqual(0.6 * DECOR.locker.front.w);
    expect(DECOR.table.side.w).toBeLessThanOrEqual(0.7 * DECOR.table.front.w);
    expect(DECOR.bunk.side.w).toBeLessThan(DECOR.bunk.front.w);
    for (const k of DIRECTIONAL) expect(DECOR[k].back.w, k).toBe(DECOR[k].front.w);
  });

  it('the views are different drawings', () => {
    for (const k of DIRECTIONAL) {
      expect(same(DECOR[k].side, DECOR[k].front), k).toBe(false);
      expect(same(DECOR[k].back, DECOR[k].front), k).toBe(false);
    }
  });

  it('the locker back is a plain panel: no bright handles or card holders', () => {
    const count = (px: Uint8Array, c: number): number => px.reduce((n, p) => n + (p === c ? 1 : 0), 0);
    for (const c of [C.metalLight, C.smockLight]) {
      expect(count(DECOR.locker.front.px, c)).toBeGreaterThan(0);
      expect(count(DECOR.locker.back.px, c)).toBe(0);
      expect(count(DECOR.locker.side.px, c)).toBe(0);
    }
  });
});
