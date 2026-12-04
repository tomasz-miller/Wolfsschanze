import { describe, expect, it } from 'vitest';
import { DECOR_SIZE, buildDecor } from '../../src/art/decor';
import { C, FLASH_INDICES, PALETTE } from '../../src/art/palette';
import type { DecorSprite } from '../../src/level/types';
import { DECOR_SCALE, GUARD_SCALE } from '../../src/render/sprites';

const KINDS: readonly DecorSprite[] = ['table', 'barrel', 'locker', 'bunk'];
const DECOR = buildDecor();

describe('decor sprites', () => {
  it('has a sprite for every decor kind and nothing else', () => {
    expect(Object.keys(DECOR).sort()).toEqual([...KINDS].sort());
  });

  it('every sprite is non-empty and has the declared frame size', () => {
    for (const k of KINDS) {
      const s = DECOR[k];
      const [w, h] = DECOR_SIZE[k];
      expect([s.w, s.h], k).toEqual([w, h]);
      expect(s.px.length, k).toBe(w * h);
      let opaque = 0;
      for (const p of s.px) if (p !== 0) opaque++;
      expect(opaque, k).toBeGreaterThan((w * h) / 5);
    }
  });

  it('uses only valid palette indices, no muzzle flash colours, and the palette stays within 48 colours', () => {
    expect(PALETTE.length).toBeLessThanOrEqual(48);
    for (const k of KINDS) {
      for (const p of DECOR[k].px) {
        expect(p, k).toBeLessThan(PALETTE.length);
        expect(FLASH_INDICES.includes(p), k).toBe(false);
      }
    }
  });

  it('the drawing stays inside the frame: outlined all round, resting on the bottom row', () => {
    for (const k of KINDS) {
      const s = DECOR[k];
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
    for (const k of KINDS) {
      const s = DECOR[k];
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
    const h = (k: DecorSprite): number => DECOR_SIZE[k][1];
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
    for (const k of KINDS) expect((DECOR_SIZE[k][0] * GUARD_SCALE) / 48, k).toBeLessThanOrEqual(1);
  });
});
