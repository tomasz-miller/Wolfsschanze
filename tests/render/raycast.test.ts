import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';
import { SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import { cameraFromPlayer, castRay, drawWorldGeometry, unlitShade } from '../../src/render/raycast';
import { buildTextures } from '../../src/render/textures';

function worldOf(grid: string[]) {
  return createWorld(
    parseLevel({ id: 't', name: 'T', grid, objects: [], player: { x: 1, y: 1, facing: 'E' } }),
    1,
    DEFAULT_LOADOUT,
  );
}

describe('castRay', () => {
  it('hits wall straight ahead at expected distance', () => {
    const w = worldOf(['#####', '#...#', '#####']);
    const h = castRay(w, 1.5, 1.5, 1, 0);
    expect(h.dist).toBeCloseTo(2.5, 6);
    expect(h.tx).toBe(4);
    expect(h.ty).toBe(1);
    expect(h.tex).toBe('concrete');
    expect(h.door).toBeUndefined();
  });

  it('side and normal correct', () => {
    const w = worldOf(['#####', '#...#', '#...#', '#...#', '#####']);
    const cases: [number, number, 0 | 1, number, number][] = [
      [1, 0, 0, -1, 0],
      [-1, 0, 0, 1, 0],
      [0, 1, 1, 0, -1],
      [0, -1, 1, 0, 1],
    ];
    for (const [dx, dy, side, nx, ny] of cases) {
      const h = castRay(w, 2.5, 2.5, dx, dy);
      expect(h.side).toBe(side);
      expect(h.nx).toBe(nx);
      expect(h.ny).toBe(ny);
      expect(h.dist).toBeCloseTo(1.5, 6);
      expect(h.wallU).toBeGreaterThanOrEqual(0);
      expect(h.wallU).toBeLessThan(1);
    }
  });

  it('half-open door hit offset', () => {
    const w = worldOf(['#####', '#.D.#', '#####']);
    w.doors[0]!.open = 0.5;
    // u = 0.2 < open: passes through to the back wall at x=4
    const through = castRay(w, 1.5, 1.2, 1, 0);
    expect(through.door).toBeUndefined();
    expect(through.dist).toBeCloseTo(2.5, 6);
    // u = 0.8 > open: hits the plane at the tile centre (x=2.5), texture u shifted by open
    const hit = castRay(w, 1.5, 1.8, 1, 0);
    expect(hit.door).toBe(0);
    expect(hit.dist).toBeCloseTo(1.0, 6);
    expect(hit.wallU).toBeCloseTo(0.3, 6);
    expect(hit.tex).toBe('door');
    expect(hit.side).toBe(0);
    expect(hit.nx).toBe(-1);
  });

  it('side wall of door tile uses doorFrame', () => {
    const w = worldOf(['#######', '#..#..#', '#..D..#', '#..#..#', '#######']);
    // Standing in the doorway, looking along the wall line: the previous DDA cell is the door tile.
    const h = castRay(w, 3.5, 2.5, 0, -1);
    expect(h.tx).toBe(3);
    expect(h.ty).toBe(1);
    expect(h.tex).toBe('doorFrame');
    // Same through the open part of an opened door, from the room.
    w.doors[0]!.open = 1;
    const through = castRay(w, 1.5, 2.5, 1, 0.3);
    expect(through.tex).not.toBe('door');
  });

  it('wall seen from room next to door keeps own texture', () => {
    const w = worldOf(['#######', '#..#..#', '#..D..#', '#..#..#', '#######']);
    const h = castRay(w, 1.5, 1.5, 1, 0);
    expect(h.tx).toBe(3);
    expect(h.ty).toBe(1);
    expect(h.tex).toBe('concrete');
  });

  it('door texture not mirrored from other side', () => {
    const w = worldOf(['#####', '#.D.#', '#####']);
    for (const open of [0, 0.3]) {
      w.doors[0]!.open = open;
      const fromW = castRay(w, 1.5, 1.75, 1, 0);
      const fromE = castRay(w, 3.5, 1.75, -1, 0);
      expect(fromW.door).toBe(0);
      expect(fromE.door).toBe(0);
      // Same physical point: columns are mirror images (back face of the panel).
      expect(fromW.wallU + fromE.wallU).toBeCloseTo(1, 6);
    }
    // Same for a door in a N-S passage.
    const v = worldOf(['###', '#.#', '#D#', '#.#', '###']);
    const fromN = castRay(v, 1.75, 1.5, 0, 1);
    const fromS = castRay(v, 1.75, 3.5, 0, -1);
    expect(fromN.wallU + fromS.wallU).toBeCloseTo(1, 6);
  });

  it('pushwall offset shifts hit', () => {
    const w = worldOf(['#######', '#.P..##', '#######']);
    const pw = w.pushwalls[0]!;
    pw.active = true;
    pw.dir = { x: 1, y: 0 };
    w.grid.setTile(2, 1, 'empty');
    pw.offset = 0;
    const d0 = castRay(w, 1.5, 1.5, 1, 0).dist;
    pw.offset = 0.5;
    const h = castRay(w, 1.5, 1.5, 1, 0);
    expect(d0).toBeCloseTo(0.5, 6);
    expect(h.dist - d0).toBeCloseTo(0.5, 6);
    expect(h.tex).toBe('concrete');
    expect(h.side).toBe(0);
  });
});

describe('drawWorldGeometry', () => {
  it('fills the view area, depth and leaves the HUD untouched', () => {
    const w = worldOf(['##########', '#........#', '#........#', '#........#', '##########']);
    w.player.pos = { x: 2.5, y: 2.5 };
    w.player.angle = 0;
    const fb = createFramebuffer(SCREEN_W, SCREEN_H);
    drawWorldGeometry(fb, w, buildTextures(1), unlitShade);
    for (let y = 0; y < VIEW_H; y++) {
      for (let x = 0; x < SCREEN_W; x++) {
        const i = (y * SCREEN_W + x) * 3;
        expect(fb.rgb[i]! + fb.rgb[i + 1]! + fb.rgb[i + 2]!).toBeGreaterThan(0);
      }
    }
    for (let i = VIEW_H * SCREEN_W * 3; i < fb.rgb.length; i++) expect(fb.rgb[i]).toBe(0);
    for (let x = 0; x < SCREEN_W; x++) expect(fb.depth[x]).toBeGreaterThan(0);
    const cam = cameraFromPlayer(w.player);
    const centre = SCREEN_W / 2;
    const cx = (2 * (centre + 0.5)) / SCREEN_W - 1;
    const hit = castRay(w, cam.pos.x, cam.pos.y, cam.dirX + cam.planeX * cx, cam.dirY + cam.planeY * cx);
    expect(fb.depth[centre]).toBeCloseTo(hit.dist, 4);
  });
});
