import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import { validateLevel } from '../../src/level/validate';
import { CAMPAIGN, TEST_LEVEL } from '../../src/level/levels';

describe('test level', () => {
  it('parses and validates with no issues', () => {
    const level = parseLevel(TEST_LEVEL);
    expect(validateLevel(level)).toEqual([]);
  });
  it('is not part of the campaign', () => {
    expect(CAMPAIGN).not.toContain(TEST_LEVEL);
  });
});
