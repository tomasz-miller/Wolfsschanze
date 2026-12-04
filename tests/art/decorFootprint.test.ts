import { describe, expect, it } from 'vitest';
import { DECOR_SIZE } from '../../src/art/decor';
import { DECOR_FOOTPRINT, decorRect } from '../../src/level/decorFootprint';
import { GUARD_SCALE } from '../../src/render/sprites';

/** Tiles per sprite pixel: a 48 px guard is GUARD_SCALE wall heights high. */
const PX = GUARD_SCALE / 48;

describe('decor footprint (R15b2c-1)', () => {
  it('equals the art frame widths times the sprite pixel size, so sim and art cannot drift', () => {
    for (const kind of ['table', 'locker', 'bunk'] as const) {
      expect(DECOR_FOOTPRINT[kind].width, kind).toBeCloseTo(DECOR_SIZE[kind].front[0] * PX, 12);
      expect(DECOR_FOOTPRINT[kind].depth, kind).toBeCloseTo(DECOR_SIZE[kind].side[0] * PX, 12);
    }
    expect(DECOR_FOOTPRINT.barrel.width).toBeCloseTo(DECOR_SIZE.barrel[0] * PX, 12);
    expect(DECOR_FOOTPRINT.barrel.depth).toBeCloseTo(DECOR_SIZE.barrel[0] * PX, 12);
  });

  it('has the listed sizes in tiles', () => {
    expect(DECOR_FOOTPRINT.table).toEqual({ width: 0.6375, depth: 0.375 });
    expect(DECOR_FOOTPRINT.locker).toEqual({ width: 0.4875, depth: 0.2625 });
    expect(DECOR_FOOTPRINT.bunk).toEqual({ width: 0.9, depth: 0.45 });
    expect(DECOR_FOOTPRINT.barrel).toEqual({ width: 0.35625, depth: 0.35625 });
  });

  it('runs the width along x for N/S facings and along y for E/W; default facing is S', () => {
    const at = (facing?: 'N' | 'E' | 'S' | 'W') =>
      decorRect({ type: 'decor', sprite: 'table', x: 2.5, y: 1.5, solid: true, ...(facing ? { facing } : {}) });
    for (const f of [undefined, 'N', 'S'] as const) {
      const r = at(f);
      expect(r.x1 - r.x0, String(f)).toBeCloseTo(0.6375, 12);
      expect(r.y1 - r.y0, String(f)).toBeCloseTo(0.375, 12);
      expect((r.x0 + r.x1) / 2).toBeCloseTo(2.5, 12);
      expect((r.y0 + r.y1) / 2).toBeCloseTo(1.5, 12);
    }
    for (const f of ['E', 'W'] as const) {
      const r = at(f);
      expect(r.x1 - r.x0, f).toBeCloseTo(0.375, 12);
      expect(r.y1 - r.y0, f).toBeCloseTo(0.6375, 12);
    }
  });
});
