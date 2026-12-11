import type { KeyValueStore } from '../platform/storage';

export interface Options {
  gamma: number;
  sensitivity: number;
  volume: number;
  /** Tactical AI (the local decision server): on only when exactly `true`; Off is the missing key, never `false`. */
  tacticalAi?: boolean;
}

export const OPTION_RANGES = { gamma: [0.6, 1.6], sensitivity: [0.2, 3], volume: [0, 1] } as const;
export const DEFAULT_OPTIONS: Options = { gamma: 1.0, sensitivity: 1, volume: 0.8 };
export const OPTIONS_KEY = 'wolfsschanze.options.v1';

const clamp = (v: number, [lo, hi]: readonly [number, number]): number => Math.min(hi, Math.max(lo, v));

/** The sliders clamped; `tacticalAi` is kept only when exactly `true`, otherwise the key is dropped (Off). */
export function clampOptions(o: Options): Options {
  const sliders = {
    gamma: clamp(o.gamma, OPTION_RANGES.gamma),
    sensitivity: clamp(o.sensitivity, OPTION_RANGES.sensitivity),
    volume: clamp(o.volume, OPTION_RANGES.volume),
  };
  return o.tacticalAi === true ? { ...sliders, tacticalAi: true } : sliders;
}

/** `o` with Tactical AI on (`tacticalAi: true`) or off (no key). */
export function withTacticalAi(o: Options, on: boolean): Options {
  return clampOptions({ ...o, tacticalAi: on });
}

const field = (v: unknown, def: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : def);

/**
 * Reads the options; anything missing or invalid falls back to the defaults (per field), out-of-range is clamped.
 * Tactical AI is on only for a stored `true`. Never throws.
 */
export function loadOptions(store: KeyValueStore): Options {
  try {
    const raw = store.get(OPTIONS_KEY);
    if (!raw) return { ...DEFAULT_OPTIONS };
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return { ...DEFAULT_OPTIONS };
    const r = v as Record<string, unknown>;
    if (r.version !== 1) return { ...DEFAULT_OPTIONS };
    return clampOptions({
      gamma: field(r.gamma, DEFAULT_OPTIONS.gamma),
      sensitivity: field(r.sensitivity, DEFAULT_OPTIONS.sensitivity),
      volume: field(r.volume, DEFAULT_OPTIONS.volume),
      tacticalAi: r.tacticalAi === true,
    });
  } catch {
    return { ...DEFAULT_OPTIONS };
  }
}

/** Writes the clamped options (`tacticalAi` only when on); a failing store is ignored. */
export function saveOptions(store: KeyValueStore, o: Options): void {
  try {
    store.set(OPTIONS_KEY, JSON.stringify({ version: 1, ...clampOptions(o) }));
  } catch {
    // Storage unavailable: nothing to do.
  }
}
