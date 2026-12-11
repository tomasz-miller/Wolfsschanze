import { describe, expect, it } from 'vitest';
import { devCheat } from '../../src/game/dev';

describe('devCheat F4', () => {
  it('F4 maps to tacticsLog only under ?dev', () => {
    expect(devCheat('F4', true)).toBe('tacticsLog');
    expect(devCheat('F4', false)).toBeNull();
  });
});
