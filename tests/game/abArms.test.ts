import { describe, expect, it } from 'vitest';
import { abArms } from '../../src/game/dev';

describe('abArms (AI-PROMPT Task 4)', () => {
  const run = (search: string) => {
    const warnings: string[] = [];
    const arms = abArms(search, (m) => void warnings.push(m));
    return { arms, warnings };
  };

  it('defaults to v1 without an ab parameter, silently', () => {
    expect(run('')).toEqual({ arms: ['v1'], warnings: [] });
    expect(run('?dev')).toEqual({ arms: ['v1'], warnings: [] });
  });

  it('an invalid ab parameter gives v1 and exactly one warning', () => {
    for (const search of ['?dev&ab=v1,v1', '?dev&ab=v1', '?dev&ab=v1,nope', '?dev&ab=', '?dev&ab=v1,v1,v1']) {
      const { arms, warnings } = run(search);
      expect(arms).toEqual(['v1']);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/ab/);
    }
  });
});
