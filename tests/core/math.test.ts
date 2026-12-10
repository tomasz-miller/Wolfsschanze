import { describe, expect, it } from 'vitest';
import { angleTo, normAngle } from '../../src/core/math';

describe('math', () => {
  it('normAngle(3*PI) is PI', () => {
    expect(normAngle(3 * Math.PI)).toBeCloseTo(Math.PI, 9);
  });

  it('normAngle(-3*PI/2) is PI/2', () => {
    expect(normAngle((-3 * Math.PI) / 2)).toBeCloseTo(Math.PI / 2, 9);
  });

  it('angleTo returns direction from one point to another', () => {
    expect(angleTo({ x: 1, y: 1 }, { x: 1, y: 3 })).toBeCloseTo(Math.PI / 2, 9);
    expect(angleTo({ x: 0, y: 0 }, { x: -1, y: 0 })).toBeCloseTo(Math.PI, 9);
  });
});
