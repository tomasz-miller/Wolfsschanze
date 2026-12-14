import { PROMPTS, type PromptVersion } from './prompts';

/**
 * The two prompt ids of an A/B test from the `ab` query parameter (`?ab=v1,v2`): exactly two distinct ids, both own
 * keys of `known`; anything else (missing, one id, more than two, a repeat, an unknown id) gives null. Pure: it reports
 * nothing.
 */
export function parseAb(
  search: string,
  known: Readonly<Record<string, PromptVersion>> = PROMPTS,
): [string, string] | null {
  const value = new URLSearchParams(search).get('ab');
  if (value === null) return null;
  const ids = value.split(',');
  if (ids.length !== 2) return null;
  const [a, b] = ids as [string, string];
  if (a === b || !Object.hasOwn(known, a) || !Object.hasOwn(known, b)) return null;
  return [a, b];
}

/**
 * Which prompt version each squad is asked with. A squad gets its arm the first time it is asked in a level and keeps
 * it until `startLevel`. The first squad asked in a level gets the arm picked by one `rand()` value; each next new squad
 * gets the arm after the previous new squad's, so with two arms they alternate in order of first request. With one arm
 * every squad gets it and `rand` is never called. Outside the sim, so `rand` may be `Math.random`.
 */
export class PromptAssigner {
  private readonly bySquad = new Map<number, string>();
  /** Index of the arm the latest new squad got; -1 before the first one of a level. */
  private last = -1;

  constructor(
    private readonly arms: readonly string[],
    private readonly rand: () => number,
  ) {
    if (arms.length === 0) throw new RangeError('PromptAssigner needs at least one arm');
  }

  /** A new level (or restart): every squad is new again and the first one draws again. */
  startLevel(): void {
    this.bySquad.clear();
    this.last = -1;
  }

  versionFor(squad: number): string {
    const known = this.bySquad.get(squad);
    if (known !== undefined) return known;
    const n = this.arms.length;
    let i: number;
    if (n === 1) i = 0;
    else if (this.last < 0) i = Math.min(n - 1, Math.max(0, Math.floor(this.rand() * n)));
    else i = (this.last + 1) % n;
    this.last = i;
    const id = this.arms[i]!;
    this.bySquad.set(squad, id);
    return id;
  }
}
