import { describe, expect, it } from 'vitest';
import { ITEM_SIZE, buildItems } from '../../src/art/items';
import { C, FLASH_INDICES, PALETTE } from '../../src/art/palette';
import type { Sprite } from '../../src/art/paperdoll';
import type { PickupKind } from '../../src/level/types';

const KINDS: readonly PickupKind[] = ['medkit', 'ration', 'ammo', 'lmg', 'hmg', 'brassKey', 'ironKey'];
const ITEMS = buildItems();

/** Opaque pixel count per palette index, outline excluded. */
function histogram(s: Sprite): Map<number, number> {
  const h = new Map<number, number>();
  for (const p of s.px) if (p !== 0 && p !== C.outline) h.set(p, (h.get(p) ?? 0) + 1);
  return h;
}

function dominant(s: Sprite): number {
  let best = 0;
  let n = -1;
  for (const [idx, count] of histogram(s)) {
    if (count > n) {
      best = idx;
      n = count;
    }
  }
  return best;
}

describe('item sprites', () => {
  it('has a sprite for every pickup kind and nothing else', () => {
    expect(Object.keys(ITEMS).sort()).toEqual([...KINDS].sort());
  });

  it('every sprite is non-empty and has the declared frame size', () => {
    for (const k of KINDS) {
      const s = ITEMS[k];
      const [w, h] = ITEM_SIZE[k];
      expect([s.w, s.h], k).toEqual([w, h]);
      expect(s.px.length, k).toBe(w * h);
      let opaque = 0;
      for (const p of s.px) if (p !== 0) opaque++;
      expect(opaque, k).toBeGreaterThan((w * h) / 5);
    }
  });

  it('uses only valid palette indices and the palette stays within 48 colours', () => {
    expect(PALETTE.length).toBeLessThanOrEqual(48);
    for (const k of KINDS) for (const p of ITEMS[k].px) expect(p, k).toBeLessThan(PALETTE.length);
  });

  it('no item uses the muzzle flash colours', () => {
    for (const k of KINDS) for (const p of ITEMS[k].px) expect(FLASH_INDICES.includes(p), k).toBe(false);
  });

  it('every sprite touches its bottom row, so it rests on the floor, and is outlined', () => {
    for (const k of KINDS) {
      const s = ITEMS[k];
      let bottom = 0;
      for (let x = 0; x < s.w; x++) if (s.px[(s.h - 1) * s.w + x] !== 0) bottom++;
      expect(bottom, k).toBeGreaterThan(0);
      expect(s.px.includes(C.outline), k).toBe(true);
    }
  });

  it('a sprite pixel is about the size of an enemy pixel and the objects have believable sizes', () => {
    // Small boxes and keys stay under a third of a guard's height; the guns are long and low.
    for (const k of ['medkit', 'ration', 'ammo', 'brassKey', 'ironKey'] as const) {
      expect(ITEM_SIZE[k][1], k).toBeLessThanOrEqual(16);
      expect(ITEM_SIZE[k][0], k).toBeLessThanOrEqual(18);
    }
    for (const k of ['lmg', 'hmg'] as const) expect(ITEM_SIZE[k][0] / ITEM_SIZE[k][1], k).toBeGreaterThan(2.5);
    expect(ITEM_SIZE.hmg[0]).toBeGreaterThan(ITEM_SIZE.lmg[0]);
  });

  it('brass and iron keys differ in their dominant colour and match the door accents', () => {
    const brass = dominant(ITEMS.brassKey);
    const iron = dominant(ITEMS.ironKey);
    expect(brass).not.toBe(iron);
    expect(PALETTE[brass]).toEqual([200, 155, 45]);
    expect(PALETTE[iron]).toEqual([95, 105, 125]);
  });

  it('the keys share one shape', () => {
    const a = ITEMS.brassKey;
    const b = ITEMS.ironKey;
    expect([a.w, a.h]).toEqual([b.w, b.h]);
    for (let i = 0; i < a.px.length; i++) expect(a.px[i] === 0).toBe(b.px[i] === 0);
  });

  it('medkit, ration and ammo differ in their dominant colour', () => {
    const d = [dominant(ITEMS.medkit), dominant(ITEMS.ration), dominant(ITEMS.ammo)];
    expect(new Set(d).size).toBe(3);
  });

  it('the medkit carries a crimson mark that is not a cross', () => {
    const s = ITEMS.medkit;
    const red: [number, number][] = [];
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) if (s.px[y * s.w + x] === C.crimson) red.push([x, y]);
    expect(red.length).toBeGreaterThanOrEqual(6);
    // A cross has its widest row in the middle of the mark; a drop has it in the lower half and a single tip on top.
    const ys = red.map((p) => p[1]);
    const top = Math.min(...ys);
    const width = (y: number): number => red.filter((p) => p[1] === y).length;
    expect(width(top)).toBe(1);
    expect(width(Math.max(...ys))).toBeGreaterThan(1);
  });
});
