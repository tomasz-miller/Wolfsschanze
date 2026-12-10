/** A string key-value store; the only way game code touches localStorage. Implementations never throw. */
export interface KeyValueStore {
  get(k: string): string | null;
  set(k: string, v: string): void;
}

type WebStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** A store that lives as long as the page (tests, `?give=all` sessions, and the fallback of browserStore). */
export function memoryStore(): KeyValueStore {
  const data = new Map<string, string>();
  return {
    get: (k) => data.get(k) ?? null,
    set: (k, v) => void data.set(k, v),
  };
}

/** `globalThis.localStorage`, or null where it is missing or reading it throws (blocked storage, sandboxed frames). */
function findLocalStorage(): WebStorage | null {
  try {
    const ls = (globalThis as { localStorage?: WebStorage }).localStorage;
    return ls && typeof ls.getItem === 'function' && typeof ls.setItem === 'function' ? ls : null;
  } catch {
    return null;
  }
}

/**
 * Wraps localStorage in try/catch. Where it is unavailable, or as soon as a read or write throws (private mode,
 * quota, revoked permission), the store keeps working from memory for the rest of the page's life, so a value just
 * written is always the one read back.
 */
export function browserStore(): KeyValueStore {
  let ls = findLocalStorage();
  const mem = memoryStore();
  return {
    get(k) {
      if (ls) {
        try {
          return ls.getItem(k);
        } catch {
          ls = null;
        }
      }
      return mem.get(k);
    },
    set(k, v) {
      mem.set(k, v);
      if (!ls) return;
      try {
        ls.setItem(k, v);
      } catch {
        ls = null;
      }
    },
  };
}
