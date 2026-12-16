import { describe, expect, it } from 'vitest';
import { PromptAssigner, parseAb } from '../../src/tactics/ab';
import { PROMPTS, type PromptVersion } from '../../src/tactics/prompts';

const v2: PromptVersion = { ...PROMPTS.v1, id: 'v2' };
const KNOWN = { v1: PROMPTS.v1, v2 };

/** A rand that returns `values` in turn and counts its calls. */
function seq(...values: number[]) {
  let i = 0;
  const rand = (): number => values[i++ % values.length]!;
  return { rand, calls: () => i };
}

describe('parseAb (AI-PROMPT Task 1)', () => {
  it('two distinct known ids give the pair, in order', () => {
    expect(parseAb('?ab=v1,v2', KNOWN)).toEqual(['v1', 'v2']);
    expect(parseAb('?dev&ab=v2,v1', KNOWN)).toEqual(['v2', 'v1']);
  });

  it('anything else gives null', () => {
    expect(parseAb('?dev&ab=v1,v1', KNOWN)).toBeNull();
    expect(parseAb('?ab=v1,nope', KNOWN)).toBeNull();
    expect(parseAb('?ab=v1', KNOWN)).toBeNull();
    expect(parseAb('?ab=v1,v2,v1', KNOWN)).toBeNull();
    expect(parseAb('?ab=', KNOWN)).toBeNull();
    expect(parseAb('?dev', KNOWN)).toBeNull();
    expect(parseAb('', KNOWN)).toBeNull();
    // Only own keys count, not inherited ones.
    expect(parseAb('?ab=v1,toString', KNOWN)).toBeNull();
  });

  it('defaults to PROMPTS', () => {
    expect(parseAb('?ab=v1,v2')).toEqual(['v1', 'v2']);
    expect(parseAb('?ab=v1,v3')).toBeNull();
  });
});

describe('PromptAssigner (AI-PROMPT Task 1)', () => {
  it('alternates arms in order of first request, the first from rand', () => {
    const r = seq(0);
    const a = new PromptAssigner(['A', 'B'], r.rand);
    expect([3, 7, 9].map((s) => a.versionFor(s))).toEqual(['A', 'B', 'A']);
    expect(r.calls()).toBe(1);

    const b = new PromptAssigner(['A', 'B'], seq(0.5).rand);
    expect([3, 7, 9].map((s) => b.versionFor(s))).toEqual(['B', 'A', 'B']);
  });

  it('a squad keeps its arm until startLevel', () => {
    const r = seq(0, 0.9);
    const a = new PromptAssigner(['A', 'B'], r.rand);
    expect(a.versionFor(7)).toBe('A');
    expect(a.versionFor(3)).toBe('B');
    expect(a.versionFor(7)).toBe('A');
    expect(a.versionFor(3)).toBe('B');
    expect(r.calls()).toBe(1);

    // A new level starts over: the first squad asked draws again.
    a.startLevel();
    expect(a.versionFor(3)).toBe('B');
    expect(a.versionFor(7)).toBe('A');
    expect(r.calls()).toBe(2);
  });

  it('with one arm every squad gets it and rand is never called', () => {
    const r = seq(0.3);
    const a = new PromptAssigner(['v1'], r.rand);
    expect([0, 5, 2, 5].map((s) => a.versionFor(s))).toEqual(['v1', 'v1', 'v1', 'v1']);
    a.startLevel();
    expect(a.versionFor(1)).toBe('v1');
    expect(r.calls()).toBe(0);
  });

  it('needs at least one arm', () => {
    expect(() => new PromptAssigner([], () => 0)).toThrow(RangeError);
  });
});
