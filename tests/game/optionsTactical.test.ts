import { describe, expect, it } from 'vitest';
import {
  DEFAULT_OPTIONS,
  OPTIONS_KEY,
  clampOptions,
  loadOptions,
  saveOptions,
  withTacticalAi,
} from '../../src/game/options';
import { memoryStore } from '../../src/platform/storage';

const stored = (v: unknown) => {
  const s = memoryStore();
  s.set(OPTIONS_KEY, JSON.stringify(v));
  return s;
};

describe('Tactical AI option', () => {
  it('options without tacticalAi load as Off', () => {
    expect('tacticalAi' in DEFAULT_OPTIONS).toBe(false);
    expect(loadOptions(memoryStore()).tacticalAi === true).toBe(false);
    const o = loadOptions(stored({ version: 1, gamma: 1.2, sensitivity: 2, volume: 0.5 }));
    expect(o).toEqual({ gamma: 1.2, sensitivity: 2, volume: 0.5 });
    expect('tacticalAi' in o).toBe(false);
  });

  it('toggle flips and saves', () => {
    const store = memoryStore();
    const on = withTacticalAi(DEFAULT_OPTIONS, true);
    expect(on.tacticalAi).toBe(true);
    saveOptions(store, on);
    expect(JSON.parse(store.get(OPTIONS_KEY)!).tacticalAi).toBe(true);
    expect(loadOptions(store)).toEqual({ ...DEFAULT_OPTIONS, tacticalAi: true });

    const off = withTacticalAi(loadOptions(store), false);
    expect('tacticalAi' in off).toBe(false);
    saveOptions(store, off);
    expect('tacticalAi' in JSON.parse(store.get(OPTIONS_KEY)!)).toBe(false);
    expect('tacticalAi' in loadOptions(store)).toBe(false);

    for (const bad of [false, 'yes', 1, null, {}]) {
      const o = loadOptions(stored({ version: 1, gamma: 1, sensitivity: 1, volume: 0.8, tacticalAi: bad }));
      expect('tacticalAi' in o, String(bad)).toBe(false);
    }
  });

  it('clamping keeps a true toggle and drops a false one', () => {
    expect(clampOptions({ gamma: 9, sensitivity: 1, volume: 0.5, tacticalAi: true })).toEqual({
      gamma: 1.6,
      sensitivity: 1,
      volume: 0.5,
      tacticalAi: true,
    });
    expect('tacticalAi' in clampOptions({ ...DEFAULT_OPTIONS, tacticalAi: false })).toBe(false);
  });
});
