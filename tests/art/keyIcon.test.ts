import { describe, expect, it } from 'vitest';
import { KEY_ICON } from '../../src/art/hudIcons';
import { HUD_H, SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import { HUD_KEYS, drawHud } from '../../src/render/hud';
import { parseLevel } from '../../src/level/parse';
import { TEST_LEVEL } from '../../src/level/levels';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';

const { w, h, px } = KEY_ICON;
const at = (x: number, y: number): number => (x < 0 || y < 0 || x >= w || y >= h ? 0 : px[y * w + x]!);
const rowCount = (y: number): number => Array.from({ length: w }, (_, x) => at(x, y)).filter((v) => v !== 0).length;

/** The shaft is the fullest row; the bow is every column with something above it. */
const shaftY = Array.from({ length: h }, (_, y) => y).reduce((best, y) => (rowCount(y) > rowCount(best) ? y : best), 0);
const isBowColumn = (x: number): boolean => Array.from({ length: shaftY }, (_, y) => at(x, y)).some((v) => v !== 0);
const bowColumns = Array.from({ length: w }, (_, x) => x).filter(isBowColumn);
const bowEnd = Math.max(...bowColumns) + 1;

describe('HUD key icon', () => {
  it('is at most 15 x 7', () => {
    expect(w).toBeLessThanOrEqual(15);
    expect(h).toBeLessThanOrEqual(7);
  });

  it('has a small bow on the left: one block of columns, at most 5 px tall', () => {
    expect(bowColumns).toEqual(Array.from({ length: bowEnd }, (_, x) => x));
    const rows = Array.from({ length: h }, (_, y) => y).filter((y) => bowColumns.some((x) => at(x, y) !== 0));
    expect(Math.max(...rows) - Math.min(...rows) + 1).toBeLessThanOrEqual(5);
    expect(bowEnd).toBeLessThanOrEqual(5);
  });

  it('has a small hole in the bow, 1 x 1 to 3 x 3', () => {
    // Empty pixels of the bow block that the outside cannot reach (4-neighbour flood from the icon's border).
    const outside = new Set<number>();
    const todo: [number, number][] = [];
    for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) if (x < 0 || y < 0 || x >= w || y >= h) todo.push([x, y]);
    while (todo.length > 0) {
      const [x, y] = todo.pop()!;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || at(nx, ny) !== 0 || outside.has(ny * w + nx)) continue;
        outside.add(ny * w + nx);
        todo.push([nx, ny]);
      }
    }
    const hole: [number, number][] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (at(x, y) === 0 && !outside.has(y * w + x)) hole.push([x, y]);
    expect(hole.length).toBeGreaterThanOrEqual(1);
    const xs = hole.map(([x]) => x);
    const ys = hole.map(([, y]) => y);
    expect(Math.max(...xs) - Math.min(...xs) + 1).toBeLessThanOrEqual(3);
    expect(Math.max(...ys) - Math.min(...ys) + 1).toBeLessThanOrEqual(3);
    expect(Math.max(...xs)).toBeLessThan(bowEnd);
  });

  it('has a shaft that is the longest part: an unbroken line right of the bow, at least 60% of the width', () => {
    for (let x = bowEnd; x < w; x++) expect(at(x, shaftY), `x ${x}`).not.toBe(0);
    expect((w - bowEnd) / w).toBeGreaterThanOrEqual(0.6);
    // Nothing above the shaft once the bow has ended.
    for (let y = 0; y < shaftY; y++) for (let x = bowEnd; x < w; x++) expect(at(x, y)).toBe(0);
  });

  it('has bits hanging below the shaft at the far end, in the shade colour', () => {
    const bits: [number, number][] = [];
    for (let y = shaftY + 1; y < h; y++) for (let x = bowEnd; x < w; x++) if (at(x, y) !== 0) bits.push([x, y]);
    expect(bits.length).toBeGreaterThanOrEqual(3);
    for (const [x, y] of bits) {
      expect(x, 'in the far third').toBeGreaterThanOrEqual(Math.floor((w * 2) / 3));
      expect(at(x, y)).toBe(2);
    }
    // At least two separate bits: a gap between them in the row under the shaft.
    const under = Array.from({ length: w }, (_, x) => (at(x, shaftY + 1) !== 0 ? '#' : '.')).join('');
    expect(under).toMatch(/#\.+#/);
    // The bow and the bits are apart: a bare stretch of shaft between them.
    expect(Math.min(...bits.map(([x]) => x)) - bowEnd).toBeGreaterThanOrEqual(3);
  });
});

describe('HUD keys', () => {
  const frame = (brass: boolean, iron: boolean): Uint32Array => {
    const fb = createFramebuffer(SCREEN_W, SCREEN_H);
    const p = { ...createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT).player, keys: { brass, iron } };
    drawHud(fb, p);
    return fb.out;
  };

  it('both lie inside the bar, right of the last separator, 6 px apart', () => {
    const { brass, iron } = HUD_KEYS;
    for (const r of [brass, iron]) {
      expect([r.w, r.h]).toEqual([w, h]);
      expect(r.x).toBeGreaterThan(266);
      expect(r.x + r.w).toBeLessThanOrEqual(SCREEN_W);
      expect(r.y).toBeGreaterThan(VIEW_H);
      expect(r.y + r.h).toBeLessThan(VIEW_H + HUD_H);
    }
    expect(iron.x - (brass.x + brass.w)).toBe(6);
    expect(iron.y).toBe(brass.y);
  });

  it('each key changes exactly its icon pixels, inside its own slot', () => {
    const none = frame(false, false);
    for (const id of ['brass', 'iron'] as const) {
      const r = HUD_KEYS[id];
      const owned = frame(id === 'brass', id === 'iron');
      let changed = 0;
      for (let i = 0; i < none.length; i++) {
        if (none[i] === owned[i]) continue;
        const x = i % SCREEN_W;
        const y = (i - x) / SCREEN_W;
        expect(x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h, `${id} at ${x},${y}`).toBe(true);
        expect(px[(y - r.y) * w + (x - r.x)]).not.toBe(0);
        changed++;
      }
      expect(changed).toBe(px.filter((v) => v !== 0).length);
    }
  });
});
