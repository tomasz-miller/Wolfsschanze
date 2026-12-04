import { describe, expect, it } from 'vitest';
import { buildDog } from '../../src/art/dog';
import { buildEnemyArt } from '../../src/art/enemies';
import { buildGuard } from '../../src/art/guard';
import { FLASH_INDICES, PALETTE } from '../../src/art/palette';
import type { Sprite, SpriteSet } from '../../src/art/paperdoll';
import { buildRatzenhuber } from '../../src/art/ratzenhuber';
import { buildSoldier } from '../../src/art/soldier';

const SETS: Record<'guard' | 'soldier' | 'dog' | 'boss', SpriteSet> = {
  guard: buildGuard(),
  soldier: buildSoldier(),
  dog: buildDog(),
  boss: buildRatzenhuber(),
};
const KINDS = ['guard', 'soldier', 'dog', 'boss'] as const;
const VIEWS = ['front', 'side', 'back'] as const;
/** Sprite sizes (R15a rulings): the dog and the boss come from the plan, the soldier is a wider guard frame. */
const SIZE = { guard: [32, 48], soldier: [36, 48], dog: [32, 24], boss: [40, 56] } as const;

function allFrames(set: SpriteSet): Sprite[] {
  return [...set.views.front, ...set.views.side, ...set.views.back, ...set.shoot, set.pain, ...set.death];
}

function opaqueInRow(s: Sprite, y: number): number {
  let n = 0;
  for (let x = 0; x < s.w; x++) if (s.px[y * s.w + x] !== 0) n++;
  return n;
}

function flashPixels(s: Sprite): number {
  let n = 0;
  for (const p of s.px) if (FLASH_INDICES.includes(p)) n++;
  return n;
}

describe('enemy sprite sets', () => {
  it('every set has front/side/back, shoot, pain, death', () => {
    for (const k of KINDS) {
      const set = SETS[k];
      for (const v of VIEWS) expect(set.views[v].length, `${k} ${v}`).toBeGreaterThanOrEqual(2);
      expect(set.shoot, k).toHaveLength(2);
      expect(set.pain, k).toBeDefined();
      expect(set.death.length, k).toBeGreaterThanOrEqual(3);
    }
  });

  it('every frame of a set has the size of its kind', () => {
    for (const k of KINDS) {
      const [w, h] = SIZE[k];
      for (const f of allFrames(SETS[k])) {
        expect([f.w, f.h], k).toEqual([w, h]);
        expect(f.px.length, k).toBe(w * h);
      }
    }
  });

  it('all pixels use palette indices', () => {
    expect(PALETTE.length).toBeLessThanOrEqual(48);
    for (const k of KINDS) {
      for (const f of allFrames(SETS[k])) {
        let opaque = 0;
        for (const p of f.px) {
          expect(p).toBeLessThan(PALETTE.length);
          if (p !== 0) opaque++;
        }
        // Every frame has a body: at least a tenth of the frame is painted.
        expect(opaque, k).toBeGreaterThan((f.w * f.h) / 10);
      }
    }
  });

  it('standing and walking frames reach the bottom row, so feet and paws touch the floor', () => {
    for (const k of KINDS) {
      for (const v of VIEWS) {
        for (const f of SETS[k].views[v]) expect(opaqueInRow(f, f.h - 1), `${k} ${v}`).toBeGreaterThan(0);
      }
    }
  });

  it('walk frames differ from the standing frame', () => {
    for (const k of KINDS) {
      for (const v of VIEWS) {
        const [stand, ...walk] = SETS[k].views[v];
        for (const f of walk) expect(f.px.some((p, i) => p !== stand!.px[i]), `${k} ${v}`).toBe(true);
      }
    }
  });

  it('the last death frame is a body on the floor: the upper half of the frame is empty', () => {
    for (const k of KINDS) {
      const last = SETS[k].death[SETS[k].death.length - 1]!;
      for (let y = 0; y < last.h / 2; y++) expect(opaqueInRow(last, y), `${k} row ${y}`).toBe(0);
      expect(opaqueInRow(last, last.h - 1), k).toBeGreaterThan(last.w / 2);
    }
  });

  it('guard, soldier and boss fire frames carry a muzzle flash; no other frame does', () => {
    for (const k of ['guard', 'soldier', 'boss'] as const) {
      const set = SETS[k];
      expect(flashPixels(set.shoot[1]!), k).toBeGreaterThan(8);
      for (const f of allFrames(set)) if (f !== set.shoot[1]) expect(flashPixels(f), k).toBe(0);
    }
  });

  it('dog fire frame has no flash: it bites', () => {
    for (const f of allFrames(SETS.dog)) expect(flashPixels(f)).toBe(0);
    // The bite frame still differs from the snarl before it and from standing.
    const { shoot, views } = SETS.dog;
    expect(shoot[1]!.px.some((p, i) => p !== shoot[0]!.px[i])).toBe(true);
    expect(shoot[1]!.px.some((p, i) => p !== views.front[0]!.px[i])).toBe(true);
  });

  it('the kinds are different drawings, not recoloured guards', () => {
    const fronts = KINDS.map((k) => SETS[k].views.front[0]!);
    for (let a = 0; a < fronts.length; a++) {
      for (let b = a + 1; b < fronts.length; b++) {
        const [fa, fb] = [fronts[a]!, fronts[b]!];
        if (fa.w !== fb.w || fa.h !== fb.h) continue;
        expect(fa.px.some((p, i) => p !== fb.px[i])).toBe(true);
      }
    }
    // The soldier's long gun makes its standing silhouette wider than the guard's.
    const width = (s: Sprite): number => {
      let lo = s.w;
      let hi = -1;
      for (let y = 0; y < s.h; y++) {
        for (let x = 0; x < s.w; x++) {
          if (s.px[y * s.w + x] === 0) continue;
          lo = Math.min(lo, x);
          hi = Math.max(hi, x);
        }
      }
      return hi - lo + 1;
    };
    expect(width(SETS.soldier.views.front[0]!)).toBeGreaterThan(width(SETS.guard.views.front[0]!));
  });

  it('buildEnemyArt has a set for every kind', () => {
    const art = buildEnemyArt();
    for (const k of KINDS) expect(art[k].shoot).toHaveLength(2);
    expect(art.dog.views.front[0]!.h).toBe(24);
    expect(art.boss.views.front[0]!.w).toBe(40);
  });
});
