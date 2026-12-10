import { describe, expect, it } from 'vitest';
import { buildGuard } from '../../src/art/guard';
import { PALETTE } from '../../src/art/palette';
import type { Sprite } from '../../src/art/paperdoll';

function allFrames(set: ReturnType<typeof buildGuard>): Sprite[] {
  return [...set.views.front, ...set.views.side, ...set.views.back, ...set.shoot, set.pain, ...set.death];
}

function opaqueInRow(s: Sprite, y: number): number {
  let n = 0;
  for (let x = 0; x < s.w; x++) if (s.px[y * s.w + x] !== 0) n++;
  return n;
}

describe('palette', () => {
  it('palette has at most 48 colors and index 0 is transparent', () => {
    expect(PALETTE.length).toBeLessThanOrEqual(48);
    expect(PALETTE.length).toBeGreaterThan(1);
    expect(PALETTE[0]).toEqual([0, 0, 0]);
    for (const c of PALETTE) {
      expect(c).toHaveLength(3);
      for (const v of c) expect(Number.isInteger(v) && v >= 0 && v <= 255).toBe(true);
    }
  });
});

describe('guard sprite set', () => {
  const g = buildGuard();

  it('guard set has 3 views, ≥2 walk frames, ≥3 death frames, size 32x48', () => {
    for (const v of ['front', 'side', 'back'] as const) expect(g.views[v].length).toBeGreaterThanOrEqual(2);
    expect(g.shoot.length).toBeGreaterThanOrEqual(2);
    expect(g.death.length).toBeGreaterThanOrEqual(3);
    for (const f of allFrames(g)) {
      expect(f.w).toBe(32);
      expect(f.h).toBe(48);
      expect(f.px.length).toBe(32 * 48);
    }
  });

  it('every pixel is a valid palette index and every frame has a body', () => {
    for (const f of allFrames(g)) {
      let opaque = 0;
      for (const p of f.px) {
        expect(p).toBeLessThan(PALETTE.length);
        if (p !== 0) opaque++;
      }
      expect(opaque).toBeGreaterThan(150);
    }
  });

  it('standing and walking frames reach the bottom row, so feet touch the floor', () => {
    for (const v of ['front', 'side', 'back'] as const) {
      for (const f of g.views[v]) expect(opaqueInRow(f, 47)).toBeGreaterThan(0);
    }
  });

  it('guard helmet top row is the same in every upright view', () => {
    const firstRow = (f: Sprite): number => {
      for (let y = 0; y < f.h; y++) if (opaqueInRow(f, y) > 0) return y;
      return -1;
    };
    const tops = (['front', 'side', 'back'] as const).flatMap((v) => g.views[v].map(firstRow));
    expect(new Set(tops).size).toBe(1);
  });

  it('walk frames differ from the standing frame', () => {
    for (const v of ['front', 'side', 'back'] as const) {
      const [stand, walk] = [g.views[v][0]!, g.views[v][1]!];
      expect(stand.px.some((v, i) => v !== walk.px[i])).toBe(true);
    }
  });

  it('last death frame is a body on the ground filling the bottom rows', () => {
    const last = g.death[g.death.length - 1]!;
    expect(opaqueInRow(last, 47)).toBeGreaterThan(20);
    expect(opaqueInRow(last, 44)).toBeGreaterThan(20);
    // Nothing tall: the upper half of the frame is empty.
    for (let y = 0; y < 30; y++) expect(opaqueInRow(last, y)).toBe(0);
  });

  it('guard uses at most 32 palette colours, leaving room for other sprites', () => {
    const used = new Set<number>();
    for (const f of allFrames(g)) for (const p of f.px) used.add(p);
    expect(used.size).toBeLessThanOrEqual(32);
  });
});
