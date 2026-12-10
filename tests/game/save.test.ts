import { afterEach, describe, expect, it } from 'vitest';
import { SAVE_KEY, clearSave, loadSave, writeSave, type SaveData } from '../../src/game/save';
import { browserStore, memoryStore, type KeyValueStore } from '../../src/platform/storage';
import { AMMO_MAX } from '../../src/sim/tuning';

const SAVE: SaveData = {
  version: 1,
  levelIndex: 1,
  loadout: { health: 73, ammo: 41, weapons: ['knife', 'pistol', 'lmg'], current: 'lmg' },
};

const throwing: KeyValueStore = {
  get() {
    throw new Error('SecurityError');
  },
  set() {
    throw new Error('QuotaExceededError');
  },
};

/** Stores `value` (any JSON) under the save key. */
function storeWith(value: unknown): KeyValueStore {
  const s = memoryStore();
  s.set(SAVE_KEY, typeof value === 'string' ? value : JSON.stringify(value));
  return s;
}

describe('save', () => {
  it('save roundtrip', () => {
    const store = memoryStore();
    writeSave(store, SAVE);
    expect(store.get('wolfsschanze.save.v1')).not.toBeNull();
    expect(loadSave(store, 3)).toEqual(SAVE);
  });

  it('a loaded save does not share arrays with the stored data or the caller', () => {
    const store = memoryStore();
    const s: SaveData = { ...SAVE, loadout: { ...SAVE.loadout, weapons: SAVE.loadout.weapons.slice() } };
    writeSave(store, s);
    s.loadout.weapons.push('hmg');
    const a = loadSave(store, 3)!;
    a.loadout.weapons.push('hmg');
    expect(loadSave(store, 3)!.loadout.weapons).toEqual(['knife', 'pistol', 'lmg']);
  });

  it('no save returns null', () => {
    expect(loadSave(memoryStore(), 3)).toBeNull();
  });

  it('corrupt save returns null', () => {
    for (const raw of ['', 'not json', '{', 'null', '[]', '42', '"save"', '{}']) {
      expect(loadSave(storeWith(raw), 3), raw).toBeNull();
    }
    expect(loadSave(storeWith({ ...SAVE, version: 2 }), 3)).toBeNull();
    expect(loadSave(storeWith({ ...SAVE, loadout: null }), 3)).toBeNull();
    expect(loadSave(storeWith({ version: 1, levelIndex: 0 }), 3)).toBeNull();
  });

  it('save rejects out-of-range fields', () => {
    const bad: [string, unknown][] = [
      ['levelIndex negative', { ...SAVE, levelIndex: -1 }],
      ['levelIndex fractional', { ...SAVE, levelIndex: 0.5 }],
      ['levelIndex past the last level', { ...SAVE, levelIndex: 3 }],
      ['levelIndex not a number', { ...SAVE, levelIndex: '1' }],
      ['health 0', { ...SAVE, loadout: { ...SAVE.loadout, health: 0 } }],
      ['health 101', { ...SAVE, loadout: { ...SAVE.loadout, health: 101 } }],
      ['health fractional', { ...SAVE, loadout: { ...SAVE.loadout, health: 50.5 } }],
      ['ammo negative', { ...SAVE, loadout: { ...SAVE.loadout, ammo: -1 } }],
      ['ammo over AMMO_MAX', { ...SAVE, loadout: { ...SAVE.loadout, ammo: AMMO_MAX + 1 } }],
      ['ammo not a number', { ...SAVE, loadout: { ...SAVE.loadout, ammo: null } }],
      ['unknown weapon', { ...SAVE, loadout: { ...SAVE.loadout, weapons: ['knife', 'bazooka'], current: 'knife' } }],
      ['duplicate weapon', { ...SAVE, loadout: { ...SAVE.loadout, weapons: ['knife', 'knife'], current: 'knife' } }],
      ['weapons not an array', { ...SAVE, loadout: { ...SAVE.loadout, weapons: 'knife' } }],
      ['current not owned', { ...SAVE, loadout: { ...SAVE.loadout, current: 'hmg' } }],
      ['current unknown', { ...SAVE, loadout: { ...SAVE.loadout, current: 'bazooka' } }],
    ];
    for (const [why, value] of bad) expect(loadSave(storeWith(value), 3), why).toBeNull();
    // Edges are accepted.
    const edge = { ...SAVE, levelIndex: 2, loadout: { health: 1, ammo: AMMO_MAX, weapons: ['knife'], current: 'knife' } };
    expect(loadSave(storeWith(edge), 3)).toEqual(edge);
    expect(loadSave(storeWith({ ...edge, loadout: { ...edge.loadout, health: 100, ammo: 0 } }), 3)).not.toBeNull();
  });

  it('clearSave leaves no save to load', () => {
    const store = memoryStore();
    writeSave(store, SAVE);
    clearSave(store);
    expect(loadSave(store, 3)).toBeNull();
  });

  it('storage throwing is tolerated', () => {
    expect(() => writeSave(throwing, SAVE)).not.toThrow();
    expect(() => clearSave(throwing)).not.toThrow();
    expect(loadSave(throwing, 3)).toBeNull();
  });
});

describe('browserStore', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  afterEach(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  function setLocalStorage(desc: PropertyDescriptor): void {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, ...desc });
  }

  it('writes through to localStorage', () => {
    const data = new Map<string, string>();
    setLocalStorage({
      value: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) },
    });
    const store = browserStore();
    writeSave(store, SAVE);
    expect(data.has(SAVE_KEY)).toBe(true);
    expect(loadSave(browserStore(), 3)).toEqual(SAVE);
  });

  it('storage throwing is tolerated: blocked localStorage falls back to memory', () => {
    setLocalStorage({
      get() {
        throw new Error('SecurityError');
      },
    });
    const store = browserStore();
    writeSave(store, SAVE);
    expect(loadSave(store, 3)).toEqual(SAVE);
  });

  it('storage throwing is tolerated: failing getItem/setItem fall back to memory', () => {
    setLocalStorage({
      value: {
        getItem() {
          throw new Error('SecurityError');
        },
        setItem() {
          throw new Error('QuotaExceededError');
        },
      },
    });
    const store = browserStore();
    expect(store.get('missing')).toBeNull();
    writeSave(store, SAVE);
    expect(loadSave(store, 3)).toEqual(SAVE);
  });

  it('a failed write is not shadowed by an older stored value', () => {
    const data = new Map<string, string>([['k', 'old']]);
    setLocalStorage({
      value: {
        getItem: (k: string) => data.get(k) ?? null,
        setItem() {
          throw new Error('QuotaExceededError');
        },
      },
    });
    const store = browserStore();
    store.set('k', 'new');
    expect(store.get('k')).toBe('new');
  });

  it('works without localStorage at all', () => {
    setLocalStorage({ value: undefined });
    const store = browserStore();
    store.set('k', 'v');
    expect(store.get('k')).toBe('v');
  });
});
