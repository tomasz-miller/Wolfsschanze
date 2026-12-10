import { describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS, OPTIONS_KEY, clampOptions, loadOptions, saveOptions } from '../../src/game/options';
import { memoryStore, type KeyValueStore } from '../../src/platform/storage';

const storeWith = (v: unknown): KeyValueStore => {
  const s = memoryStore();
  s.set(OPTIONS_KEY, typeof v === 'string' ? v : JSON.stringify(v));
  return s;
};

describe('options', () => {
  it('options clamp out-of-range', () => {
    expect(clampOptions({ gamma: 5, sensitivity: -1, volume: 2 })).toEqual({ gamma: 1.6, sensitivity: 0.2, volume: 1 });
    expect(clampOptions({ gamma: 0, sensitivity: 9, volume: -3 })).toEqual({ gamma: 0.6, sensitivity: 3, volume: 0 });
  });

  it('defaults on missing, bad or wrong-version data', () => {
    expect(loadOptions(memoryStore())).toEqual(DEFAULT_OPTIONS);
    expect(loadOptions(storeWith('{nope'))).toEqual(DEFAULT_OPTIONS);
    expect(loadOptions(storeWith({ version: 2, gamma: 1.2, sensitivity: 2, volume: 0.5 }))).toEqual(DEFAULT_OPTIONS);
    expect(loadOptions(storeWith([1]))).toEqual(DEFAULT_OPTIONS);
    expect(loadOptions(storeWith('null'))).toEqual(DEFAULT_OPTIONS);
  });

  it('per-field default for NaN, missing or non-number', () => {
    const o = loadOptions(storeWith({ version: 1, gamma: 'x', volume: 0.3 }));
    expect(o).toEqual({ gamma: 1, sensitivity: 1, volume: 0.3 });
    expect(loadOptions(storeWith('{"version":1,"gamma":1e999,"sensitivity":2,"volume":0.1}'))).toEqual({
      gamma: 1,
      sensitivity: 2,
      volume: 0.1,
    });
  });

  it('out-of-range stored values are clamped', () => {
    expect(loadOptions(storeWith({ version: 1, gamma: 9, sensitivity: 0, volume: 7 }))).toEqual({
      gamma: 1.6,
      sensitivity: 0.2,
      volume: 1,
    });
  });

  it('save then load round-trips and writes the clamped value', () => {
    const store = memoryStore();
    saveOptions(store, { gamma: 1.3, sensitivity: 2.5, volume: 0.4 });
    expect(loadOptions(store)).toEqual({ gamma: 1.3, sensitivity: 2.5, volume: 0.4 });
    saveOptions(store, { gamma: 99, sensitivity: 1, volume: 0.5 });
    expect(JSON.parse(store.get(OPTIONS_KEY)!).gamma).toBe(1.6);
  });

  it('never throws on a failing store', () => {
    const bad: KeyValueStore = {
      get() {
        throw new Error('x');
      },
      set() {
        throw new Error('x');
      },
    };
    expect(loadOptions(bad)).toEqual(DEFAULT_OPTIONS);
    expect(() => saveOptions(bad, DEFAULT_OPTIONS)).not.toThrow();
  });
});
