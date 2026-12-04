import { describe, expect, it } from 'vitest';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';
import { SCREEN_H, SCREEN_W, TEX, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import { cameraFromPlayer, castRay, drawWorldGeometry, unlitShade } from '../../src/render/raycast';
import { SCRAPE_E, SCRAPE_MASKS, SCRAPE_N, SCRAPE_REACH, SCRAPE_S, SCRAPE_W, scrapeTiles } from '../../src/render/scrapes';
import { buildTextures } from '../../src/render/textures';

function levelOf(grid: string[]) {
  return parseLevel({ id: 't', name: 'T', grid, objects: [], player: { x: 1.5, y: 1.5, facing: 'E' } });
}

function fnv(t: Float32Array): number {
  const b = new Uint8Array(t.buffer, t.byteOffset, t.byteLength);
  let h = 0x811c9dc5;
  for (const x of b) {
    h ^= x;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** FNV-1a of every texture of buildTextures(1) as it was before concreteSecret existed (commit a3b49d1). */
const BASE_HASHES = {
  concrete: 0xce735c6b,
  wood: 0x5b9fe3d1,
  steel: 0x6a117dbc,
  door: 0xb7c3a6a4,
  brassDoor: 0xaee78c56,
  ironDoor: 0x1d0b24a9,
  doorFrame: 0x83211860,
  elevator: 0x565ab8e8,
  alarmSwitch: 0x44c6e210,
  alarmSwitchOn: 0xa75bff7e,
  floor: 0x016c6458,
  ceiling: 0x103bf819,
} as const;

describe('secret wall texture', () => {
  it('leaves every earlier texture byte-identical', () => {
    const t = buildTextures(1);
    for (const [k, h] of Object.entries(BASE_HASHES)) {
      expect(fnv(t[k as keyof typeof BASE_HASHES]), k).toBe(h);
    }
  });

  it('is concrete with a small, bounded difference', () => {
    for (const seed of [1, 7]) {
      const t = buildTextures(seed);
      expect(t.concreteSecret.length).toBe(TEX * TEX * 3);
      let diff = 0;
      for (let i = 0; i < TEX * TEX; i++) {
        const same =
          t.concreteSecret[i * 3] === t.concrete[i * 3] &&
          t.concreteSecret[i * 3 + 1] === t.concrete[i * 3 + 1] &&
          t.concreteSecret[i * 3 + 2] === t.concrete[i * 3 + 2];
        if (!same) diff++;
      }
      expect(diff).toBeGreaterThan(0);
      expect(diff).toBeLessThan(TEX * TEX * 0.15);
    }
  });

  it('keeps the top and bottom rows of concrete, so it tiles with its neighbours', () => {
    const t = buildTextures(1);
    for (const y of [0, TEX - 1]) {
      const a = y * TEX * 3;
      expect(t.concreteSecret.slice(a, a + TEX * 3)).toEqual(t.concrete.slice(a, a + TEX * 3));
    }
  });

  it('only darkens: no texel is brighter than the same concrete texel (nothing emissive)', () => {
    const t = buildTextures(1);
    for (let i = 0; i < t.concrete.length; i++) expect(t.concreteSecret[i]).toBeLessThanOrEqual(t.concrete[i]!);
  });

  it('never changes a texel by more than a third (a mark, not a hole)', () => {
    const t = buildTextures(1);
    for (let i = 0; i < t.concrete.length; i++) expect(t.concreteSecret[i]).toBeGreaterThanOrEqual(t.concrete[i]! * 0.66);
  });
});

describe('secret wall in the ray cast', () => {
  it('TEST_LEVEL pushwall carries concreteSecret', () => {
    const level = parseLevel(TEST_LEVEL);
    expect(level.tiles[4 * level.width + 15]).toBe('pushwall');
    expect(level.tex[4 * level.width + 15]).toBe('concreteSecret');
  });

  it('standing secret wall hits as concreteSecret, its neighbours as concrete', () => {
    const w = createWorld(levelOf(['#####', '#...#', '##P##', '#...#', '#####']), 1, DEFAULT_LOADOUT);
    expect(castRay(w, 2.5, 1.5, 0, 1).tex).toBe('concreteSecret');
    expect(castRay(w, 1.5, 1.5, 0, 1).tex).toBe('concrete');
  });

  it('a block that has stopped in a new tile keeps concreteSecret', () => {
    const w = createWorld(levelOf(['#######', '#.P..##', '#######']), 1, DEFAULT_LOADOUT);
    const pw = w.pushwalls[0]!;
    // As pushwalls.ts leaves it after a full push east: origin empty, the block solid two tiles on.
    w.grid.setTile(2, 1, 'empty');
    w.grid.setTile(4, 1, 'pushwall');
    pw.offset = 2;
    pw.active = false;
    pw.done = true;
    const h = castRay(w, 1.5, 1.5, 1, 0);
    expect(h.tx).toBe(4);
    expect(h.tex).toBe('concreteSecret');
  });
});

describe('floor scrapes', () => {
  it('TEST_LEVEL: exactly the two floor tiles in front of the pushwall faces', () => {
    const level = parseLevel(TEST_LEVEL);
    const s = scrapeTiles(level);
    expect(s.length).toBe(level.width * level.height);
    const marked: [number, number, number][] = [];
    for (let i = 0; i < s.length; i++) if (s[i]) marked.push([i % level.width, Math.floor(i / level.width), s[i]!]);
    // (15,3) has the pushwall to its south, (15,5) to its north.
    expect(marked).toEqual([
      [15, 3, SCRAPE_S],
      [15, 5, SCRAPE_N],
    ]);
  });

  it('is computed once per parsed level', () => {
    const level = parseLevel(TEST_LEVEL);
    expect(scrapeTiles(level)).toBe(scrapeTiles(level));
  });

  it('marks only empty neighbours, one bit per side', () => {
    const level = levelOf(['#####', '#...#', '#.P.#', '#.#.#', '#####']);
    const s = scrapeTiles(level);
    const at = (x: number, y: number) => s[y * level.width + x];
    expect(at(2, 1)).toBe(SCRAPE_S);
    expect(at(1, 2)).toBe(SCRAPE_E);
    expect(at(3, 2)).toBe(SCRAPE_W);
    expect(at(2, 3)).toBe(0); // a wall
    expect(at(2, 2)).toBe(0); // the pushwall itself
    expect(at(1, 1)).toBe(0); // diagonal
  });

  it('masks only darken, faintly, and stay near the wall line', () => {
    expect(SCRAPE_MASKS).toHaveLength(16);
    expect(SCRAPE_REACH).toBeLessThanOrEqual(0.32);
    const reach = Math.ceil(SCRAPE_REACH * TEX);
    for (const v of SCRAPE_MASKS[0]!) expect(v).toBe(1);
    const near: Record<number, (x: number, y: number) => number> = {
      [SCRAPE_N]: (_x, y) => y,
      [SCRAPE_S]: (_x, y) => TEX - 1 - y,
      [SCRAPE_W]: (x) => x,
      [SCRAPE_E]: (x) => TEX - 1 - x,
    };
    for (const bit of [SCRAPE_N, SCRAPE_E, SCRAPE_S, SCRAPE_W]) {
      const m = SCRAPE_MASKS[bit]!;
      let marked = 0;
      for (let y = 0; y < TEX; y++) {
        for (let x = 0; x < TEX; x++) {
          const v = m[y * TEX + x]!;
          expect(v).toBeLessThanOrEqual(1);
          expect(v).toBeGreaterThanOrEqual(0.6);
          if (v < 1) {
            marked++;
            expect(near[bit]!(x, y)).toBeLessThan(reach);
          }
        }
      }
      expect(marked).toBeGreaterThan(0);
      expect(marked).toBeLessThan(TEX * TEX * 0.06);
    }
    // Two sides at once: the product of both.
    const both = SCRAPE_MASKS[SCRAPE_N | SCRAPE_E]!;
    for (let i = 0; i < TEX * TEX; i++) expect(both[i]).toBeCloseTo(SCRAPE_MASKS[SCRAPE_N]![i]! * SCRAPE_MASKS[SCRAPE_E]![i]!, 6);
  });

  it('darkens floor pixels on the scrape tile and nowhere else', () => {
    const grid = (c: string) => ['#####', '#...#', '#...#', `##${c}##`, '#####'];
    const base = buildTextures(1);
    // Same wall texels for both, so only the floor can differ.
    const tex = { ...base, concreteSecret: base.concrete };
    const draw = (c: string) => {
      const w = createWorld(levelOf(grid(c)), 1, DEFAULT_LOADOUT);
      w.player.pos = { x: 2.5, y: 1.5 };
      w.player.angle = Math.PI / 2;
      const fb = createFramebuffer(SCREEN_W, SCREEN_H);
      drawWorldGeometry(fb, w, tex, unlitShade);
      return { fb, cam: cameraFromPlayer(w.player) };
    };
    const plain = draw('#');
    const secret = draw('P');
    let changed = 0;
    let unchangedOnTile = 0;
    for (let y = 0; y < VIEW_H; y++) {
      for (let x = 0; x < SCREEN_W; x++) {
        const i = (y * SCREEN_W + x) * 3;
        const d = [0, 1, 2].map((c) => secret.fb.rgb[i + c]! - plain.fb.rgb[i + c]!);
        const cameraX = (2 * (x + 0.5)) / SCREEN_W - 1;
        const dist = VIEW_H / 2 / Math.abs(y + 0.5 - VIEW_H / 2);
        const wx = plain.cam.pos.x + (plain.cam.dirX + plain.cam.planeX * cameraX) * dist;
        const wy = plain.cam.pos.y + (plain.cam.dirY + plain.cam.planeY * cameraX) * dist;
        const onTile = y > VIEW_H / 2 && Math.floor(wx) === 2 && Math.floor(wy) === 2;
        if (d[0] === 0 && d[1] === 0 && d[2] === 0) {
          if (onTile) unchangedOnTile++;
          continue;
        }
        changed++;
        // Floor, on the tile in front of the secret wall, near the wall line, darker.
        expect(onTile, `pixel ${x},${y}`).toBe(true);
        expect(wy).toBeGreaterThan(3 - SCRAPE_REACH - 0.01);
        for (const v of d) expect(v).toBeLessThan(0);
      }
    }
    expect(changed).toBeGreaterThan(0);
    expect(unchangedOnTile).toBeGreaterThan(changed);
  });
});
