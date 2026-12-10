import { describe, expect, it } from 'vitest';
import { createRng } from '../../src/core/rng';

describe('rng', () => {
  it('same seed gives same sequence', () => {
    const a = createRng(42);
    const b = createRng(42);
    for (let i = 0; i < 5; i++) expect(a.next()).toBe(b.next());
  });

  it('values in [0,1)', () => {
    const r = createRng(7);
    for (let i = 0; i < 10000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('range(3,5) within bounds', () => {
    const r = createRng(1);
    for (let i = 0; i < 1000; i++) {
      const v = r.range(3, 5);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThan(5);
    }
  });

  it('getState returns a uint32 and advances after next()', () => {
    const r = createRng(42);
    const s0 = r.getState();
    r.next();
    const s1 = r.getState();
    for (const s of [s0, s1]) {
      expect(Number.isInteger(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(0xffffffff);
    }
    expect(s1).not.toBe(s0);
  });

  it('createRng(saved state) continues the same sequence', () => {
    const a = createRng(123);
    a.next();
    a.next();
    const b = createRng(a.getState());
    for (let i = 0; i < 5; i++) expect(b.next()).toBe(a.next());
  });
});
