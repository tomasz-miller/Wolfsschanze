import type { World } from './types';

/** Stable serialization: sorted object keys, exact numbers, array index order. */
function serialize(v: unknown): string {
  if (v === null) return 'null';
  switch (typeof v) {
    case 'number':
      return Object.is(v, -0) ? '-0' : String(v);
    case 'boolean':
      return v ? 'true' : 'false';
    case 'string':
      return JSON.stringify(v);
    case 'object': {
      if (Array.isArray(v)) {
        let s = '[';
        for (let i = 0; i < v.length; i++) s += (i ? ',' : '') + serialize(v[i]);
        return s + ']';
      }
      const rec = v as Record<string, unknown>;
      const keys = Object.keys(rec).sort();
      let s = '{';
      let first = true;
      for (const k of keys) {
        const val = rec[k];
        if (val === undefined) continue;
        s += (first ? '' : ',') + JSON.stringify(k) + ':' + serialize(val);
        first = false;
      }
      return s + '}';
    }
    default:
      throw new Error(`hashWorld: unsupported value of type ${typeof v}`);
  }
}

/** 32-bit FNV-1a over UTF-16 code units, as 8 hex digits. */
function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * Hash of all mutable simulation state. Excludes the immutable `level` and the transient `events`;
 * the rng is represented by its state and the grid by its current tiles. Every other World field
 * (including fields added later to enemies, doors, ...) is covered automatically.
 */
export function hashWorld(world: World): string {
  const { level: _level, events: _events, rng, grid, ...rest } = world;
  return fnv1a(serialize({ ...rest, rngState: rng.getState(), tiles: grid.getTiles(), gridSize: [grid.width, grid.height] }));
}
