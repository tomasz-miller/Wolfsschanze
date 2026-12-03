import { describe, expect, it } from 'vitest';
import { computeViewport } from '../../src/platform/viewport';

describe('computeViewport', () => {
  it('1366x768 -> scale 3, 960x600', () => {
    expect(computeViewport(1366, 768, 1)).toEqual({ cssW: 960, cssH: 600, scale: 3 });
  });
  it('2560x1440 -> scale 7, 2240x1400', () => {
    expect(computeViewport(2560, 1440, 1)).toEqual({ cssW: 2240, cssH: 1400, scale: 7 });
  });
  it('800x1200 portrait -> scale 2, 640x400', () => {
    expect(computeViewport(800, 1200, 1)).toEqual({ cssW: 640, cssH: 400, scale: 2 });
  });
  it('HiDPI: integer scale in device pixels (1440x900 at dpr 2 -> scale 9)', () => {
    expect(computeViewport(1440, 900, 2)).toEqual({ cssW: 1440, cssH: 900, scale: 9 });
  });
  it('tiny window falls back to fractional scale, keeps 16:10', () => {
    const v = computeViewport(240, 300, 1);
    expect(v.scale).toBeCloseTo(0.75);
    expect(v.cssW).toBeCloseTo(240);
    expect(v.cssH).toBeCloseTo(150);
  });
});
