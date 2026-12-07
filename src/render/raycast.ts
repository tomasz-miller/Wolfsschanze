import type { Vec2 } from '../core/math';
import type { WallTex } from '../level/types';
import type { Player, World } from '../sim/types';
import { VIEW_H, TEX } from './framebuffer';
import type { Framebuffer } from './framebuffer';
import { SCRAPE_MASKS, scrapeTiles } from './scrapes';
import { SWITCH_LAMP } from './textures';
import type { buildTextures } from './textures';

export interface RayHit {
  /** Perpendicular distance: the ray parameter t, hit = origin + t * (dx, dy). */
  dist: number;
  /** 0 = hit an x-face (normal +-x), 1 = y-face. */
  side: 0 | 1;
  tx: number;
  ty: number;
  /** 0..1 along the face, not mirrored depending on view side. */
  wallU: number;
  tex: WallTex | 'doorFrame';
  /** Index into world.doors when a door was hit. */
  door?: number;
  /** Unit face normal pointing back towards the ray origin. */
  nx: number;
  ny: number;
}

export interface Camera {
  pos: Vec2;
  dirX: number;
  dirY: number;
  planeX: number;
  planeY: number;
  /**
   * Eye height in wall heights above the floor (default EYE_Z). With the horizon fixed at VIEW_H / 2, a world height h
   * at perpendicular depth d is at screen row VIEW_H / 2 + (z - h) * VIEW_H / d. Only the death camera lowers it.
   */
  z?: number;
}

export type ShadeFn = (
  wx: number,
  wy: number,
  wz: number,
  nx: number,
  ny: number,
  nz: number,
  out: Float32Array,
) => void;

/** Length of the camera plane vector: the screen half-width at distance 1 (FOV of about 67 degrees). */
export const PLANE_LEN = 0.66;
/** Eye height of a standing player in wall heights above the floor: the horizon is at the middle of a wall. */
export const EYE_Z = 0.5;

export function cameraFromPlayer(p: Player): Camera {
  const dirX = Math.cos(p.angle);
  const dirY = Math.sin(p.angle);
  return {
    pos: { x: p.pos.x, y: p.pos.y },
    dirX,
    dirY,
    planeX: -dirY * PLANE_LEN,
    planeY: dirX * PLANE_LEN,
    z: EYE_Z,
  };
}

export const unlitShade: ShadeFn = (_wx, _wy, _wz, _nx, _ny, _nz, out) => {
  out[0] = 1;
  out[1] = 1;
  out[2] = 1;
};

function isDoorTile(t: string): boolean {
  return t === 'door' || t === 'brassDoor' || t === 'ironDoor';
}

function doorIndex(world: World, x: number, y: number): number {
  for (let i = 0; i < world.doors.length; i++) {
    const d = world.doors[i]!;
    if (d.x === x && d.y === y) return i;
  }
  return -1;
}

/** Flips u for the view side so textures are not mirrored (lodev rule). */
function flipU(u: number, flip: boolean): number {
  if (!flip) return u;
  const r = 1 - u;
  return r >= 1 ? 0 : r;
}

const FAR: RayHit = { dist: 1e9, side: 0, tx: 0, ty: 0, wallU: 0, tex: 'concrete', nx: 0, ny: 0 };

/** DDA ray cast from (ox,oy) along (dx,dy) (need not be unit length). */
export function castRay(world: World, ox: number, oy: number, dx: number, dy: number): RayHit {
  const { grid, level } = world;
  let mapX = Math.floor(ox);
  let mapY = Math.floor(oy);
  const stepX = dx < 0 ? -1 : 1;
  const stepY = dy < 0 ? -1 : 1;
  const deltaX = dx === 0 ? Infinity : Math.abs(1 / dx);
  const deltaY = dy === 0 ? Infinity : Math.abs(1 / dy);
  let sideX = dx === 0 ? Infinity : (dx < 0 ? ox - mapX : mapX + 1 - ox) * deltaX;
  let sideY = dy === 0 ? Infinity : (dy < 0 ? oy - mapY : mapY + 1 - oy) * deltaY;
  const maxSteps = level.width + level.height + 4;
  let prevX = mapX;
  let prevY = mapY;

  for (let n = 0; n < maxSteps; n++) {
    let side: 0 | 1;
    let t: number;
    if (sideX < sideY) {
      t = sideX;
      sideX += deltaX;
      mapX += stepX;
      side = 0;
    } else {
      t = sideY;
      sideY += deltaY;
      mapY += stepY;
      side = 1;
    }
    if (!Number.isFinite(t)) break;
    const tile = grid.tile(mapX, mapY);
    const fromX = prevX;
    const fromY = prevY;
    prevX = mapX;
    prevY = mapY;

    if (tile === 'empty') {
      // Active pushwall blocks (moving squares) covering this tile.
      for (let i = 0; i < world.pushwalls.length; i++) {
        const pw = world.pushwalls[i]!;
        if (!pw.active) continue;
        const lo = Math.floor(pw.offset);
        const hi = Math.ceil(pw.offset);
        const covers =
          (pw.x + pw.dir.x * lo === mapX && pw.y + pw.dir.y * lo === mapY) ||
          (pw.x + pw.dir.x * hi === mapX && pw.y + pw.dir.y * hi === mapY);
        if (!covers) continue;
        const hit = hitPushwall(world, pw.x + pw.dir.x * pw.offset, pw.y + pw.dir.y * pw.offset, pw.x, pw.y, ox, oy, dx, dy, mapX, mapY);
        if (hit) return hit;
      }
      continue;
    }

    if (isDoorTile(tile)) {
      const hit = hitDoor(world, mapX, mapY, ox, oy, dx, dy);
      if (hit) return hit;
      continue;
    }

    // Solid full tile ('wall', 'pushwall', 'elevator', 'alarmSwitch').
    const wallPos = side === 0 ? oy + t * dy : ox + t * dx;
    const u = wallPos - Math.floor(wallPos);
    // Screen right is the player's right (y-down grid): u must grow to the right on every face.
    const flip = side === 0 ? dx < 0 : dy > 0;
    // Side wall of the doorway (face perpendicular to the door plane, entered from the door tile): steel frame.
    const framed =
      isDoorTile(grid.tile(fromX, fromY)) && (isCorridorEW(world, fromX, fromY) ? side === 1 : side === 0);
    return {
      dist: t,
      side,
      tx: mapX,
      ty: mapY,
      wallU: flipU(u, flip),
      // A secret wall keeps its texture in the tile it stopped in (level.tex only knows where it started).
      tex: framed
        ? 'doorFrame'
        : tile === 'pushwall'
          ? 'concreteSecret'
          : (level.tex[mapY * level.width + mapX] ?? 'concrete'),
      nx: side === 0 ? -stepX : 0,
      ny: side === 1 ? -stepY : 0,
    };
  }
  return { ...FAR };
}

/** Door plane orientation: x = tx+0.5 (passage along x) when both N and S neighbours are non-empty. */
function isCorridorEW(world: World, tx: number, ty: number): boolean {
  return world.grid.tile(tx, ty - 1) !== 'empty' && world.grid.tile(tx, ty + 1) !== 'empty';
}

/** Door plane through the tile centre; slides along its plane by `open`. Null if the ray passes. */
function hitDoor(world: World, tx: number, ty: number, ox: number, oy: number, dx: number, dy: number): RayHit | null {
  const { grid, level } = world;
  const idx = doorIndex(world, tx, ty);
  if (idx < 0) return null;
  const open = world.doors[idx]!.open;
  const corridorEW = isCorridorEW(world, tx, ty);
  let t: number;
  let u: number;
  let side: 0 | 1;
  if (corridorEW) {
    if (dx === 0) return null;
    t = (tx + 0.5 - ox) / dx;
    if (t <= 0) return null;
    const hy = oy + t * dy;
    if (hy < ty || hy >= ty + 1) return null;
    u = hy - ty;
    side = 0;
  } else {
    if (dy === 0) return null;
    t = (ty + 0.5 - oy) / dy;
    if (t <= 0) return null;
    const hx = ox + t * dx;
    if (hx < tx || hx >= tx + 1) return null;
    u = hx - tx;
    side = 1;
  }
  if (u < open) return null;
  // Texture is anchored to the slab: no view-side flip, so the back view is a physical mirror image.
  return {
    dist: t,
    side,
    tx,
    ty,
    wallU: u - open,
    tex: level.tex[ty * level.width + tx] ?? 'door',
    door: idx,
    nx: side === 0 ? (dx > 0 ? -1 : 1) : 0,
    ny: side === 1 ? (dy > 0 ? -1 : 1) : 0,
  };
}

/** Ray vs the displaced unit square of a moving pushwall (slab test). Null on miss. */
function hitPushwall(
  world: World,
  bx: number,
  by: number,
  originX: number,
  originY: number,
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  tx: number,
  ty: number,
): RayHit | null {
  let tMinX = -Infinity;
  let tMaxX = Infinity;
  if (dx !== 0) {
    const a = (bx - ox) / dx;
    const b = (bx + 1 - ox) / dx;
    tMinX = Math.min(a, b);
    tMaxX = Math.max(a, b);
  } else if (ox < bx || ox > bx + 1) return null;
  let tMinY = -Infinity;
  let tMaxY = Infinity;
  if (dy !== 0) {
    const a = (by - oy) / dy;
    const b = (by + 1 - oy) / dy;
    tMinY = Math.min(a, b);
    tMaxY = Math.max(a, b);
  } else if (oy < by || oy > by + 1) return null;
  const tEnter = Math.max(tMinX, tMinY);
  const tExit = Math.min(tMaxX, tMaxY);
  if (tEnter > tExit || tEnter <= 0) return null;
  const side: 0 | 1 = tMinX >= tMinY ? 0 : 1;
  const wallPos = side === 0 ? oy + tEnter * dy - by : ox + tEnter * dx - bx;
  const u = Math.min(Math.max(wallPos, 0), 1 - 1e-9);
  // Screen right is the player's right (y-down grid): u must grow to the right on every face.
  const flip = side === 0 ? dx < 0 : dy > 0;
  const { level } = world;
  return {
    dist: tEnter,
    side,
    tx,
    ty,
    wallU: flipU(u, flip),
    tex: level.tex[originY * level.width + originX] ?? 'concrete',
    nx: side === 0 ? (dx > 0 ? -1 : 1) : 0,
    ny: side === 1 ? (dy > 0 ? -1 : 1) : 0,
  };
}

const rowDist = new Float32Array(VIEW_H);
for (let y = 0; y < VIEW_H; y++) {
  const dy = Math.abs(y + 0.5 - VIEW_H / 2);
  rowDist[y] = VIEW_H / 2 / dy;
}

/** Row distances for the last eye height other than EYE_Z (the death camera changes it every frame while it falls). */
let lowRowDist: { z: number; rows: Float32Array } | null = null;

/**
 * Perpendicular distance of the floor (rows below the horizon) or ceiling (rows above) seen in each view row with the
 * eye at `z`: floor `z * VIEW_H / (y + 0.5 - VIEW_H / 2)`, ceiling `(1 - z) * VIEW_H / (VIEW_H / 2 - y - 0.5)`.
 * The table for EYE_Z is built once; one more is kept for the last other `z`.
 */
function rowDistFor(z: number): Float32Array {
  if (z === EYE_Z) return rowDist;
  if (lowRowDist?.z !== z) {
    const rows = lowRowDist?.rows ?? new Float32Array(VIEW_H);
    const half = VIEW_H / 2;
    for (let y = 0; y < VIEW_H; y++) {
      rows[y] = y + 0.5 > half ? (z * VIEW_H) / (y + 0.5 - half) : ((1 - z) * VIEW_H) / (half - y - 0.5);
    }
    lowRowDist = { z, rows };
  }
  return lowRowDist.rows;
}

const shadeOut = new Float32Array(3);

/** Light factor the lit signal lamp of the alarm switch never drops below. */
const SWITCH_LAMP_GLOW = 1.2;
/** Red the lit signal lamp adds to the one-texel ring of box around it. */
const SWITCH_HALO = [0.1, 0.012, 0.008] as const;

/**
 * Draws walls, floor and ceiling into rows 0..VIEW_H-1 of `fb` (HUD rows untouched) and fills fb.depth and fb.pixDist.
 * `cam` defaults to the player's eye; its `z` sets the eye height.
 */
export function drawWorldGeometry(
  fb: Framebuffer,
  world: World,
  tex: ReturnType<typeof buildTextures>,
  shade: ShadeFn,
  cam: Camera = cameraFromPlayer(world.player),
): void {
  const z = cam.z ?? EYE_Z;
  const rows = rowDistFor(z);
  const { w, rgb, pixDist } = fb;
  const ox = cam.pos.x;
  const oy = cam.pos.y;
  const half = VIEW_H / 2;
  const floorTex = tex.floor;
  const ceilTex = tex.ceiling;
  const out = shadeOut;
  const alarmOn = world.alarm.active;
  const scrapes = scrapeTiles(world.level);
  const levelW = world.level.width;

  for (let x = 0; x < w; x++) {
    const cameraX = (2 * (x + 0.5)) / w - 1;
    const rdx = cam.dirX + cam.planeX * cameraX;
    const rdy = cam.dirY + cam.planeY * cameraX;
    const hit = castRay(world, ox, oy, rdx, rdy);
    fb.depth[x] = hit.dist;
    const rl = Math.hypot(rdx, rdy);
    const wallDist = hit.dist * rl;

    // One wall height in pixels; the wall spans heights 0..1, the eye is at z.
    const lineH = VIEW_H / hit.dist;
    const top = half - (1 - z) * lineH;
    const wallStart = Math.max(0, Math.ceil(top - 0.5));
    const wallEnd = Math.min(VIEW_H - 1, Math.ceil(half + z * lineH - 0.5) - 1);

    // Wall slice. The alarm switch shows its lever down, and its signal lamp glows, once the alarm is on.
    const switchOn = alarmOn && hit.tex === 'alarmSwitch';
    const wt = switchOn ? tex.alarmSwitchOn : tex[hit.tex];
    const texX = Math.min(TEX - 1, Math.floor(hit.wallU * TEX));
    const lampCol = switchOn && texX >= SWITCH_LAMP.x0 && texX <= SWITCH_LAMP.x1;
    // The box texels right around the lamp (still inside the box) pick up a little of its red.
    const haloCol = switchOn && texX >= SWITCH_LAMP.x0 - 1 && texX <= SWITCH_LAMP.x1 + 1;
    const hitX = ox + hit.dist * rdx;
    const hitY = oy + hit.dist * rdy;
    for (let y = wallStart; y <= wallEnd; y++) {
      const v = (y + 0.5 - top) / lineH;
      const texY = Math.min(TEX - 1, Math.max(0, Math.floor(v * TEX)));
      const ti = (texY * TEX + texX) * 3;
      shade(hitX, hitY, 1 - v, hit.nx, hit.ny, 0, out);
      const i = (y * w + x) * 3;
      pixDist[y * w + x] = wallDist;
      if (lampCol && texY >= SWITCH_LAMP.y0 && texY <= SWITCH_LAMP.y1) {
        // Emissive: at least its own colour, whatever the light.
        rgb[i] = wt[ti]! * Math.max(SWITCH_LAMP_GLOW, out[0]!);
        rgb[i + 1] = wt[ti + 1]! * Math.max(SWITCH_LAMP_GLOW, out[1]!);
        rgb[i + 2] = wt[ti + 2]! * Math.max(SWITCH_LAMP_GLOW, out[2]!);
        continue;
      }
      rgb[i] = wt[ti]! * out[0]!;
      rgb[i + 1] = wt[ti + 1]! * out[1]!;
      rgb[i + 2] = wt[ti + 2]! * out[2]!;
      if (haloCol && texY >= SWITCH_LAMP.y0 - 1 && texY <= SWITCH_LAMP.y1 + 1) {
        rgb[i] = rgb[i]! + SWITCH_HALO[0];
        rgb[i + 1] = rgb[i + 1]! + SWITCH_HALO[1];
        rgb[i + 2] = rgb[i + 2]! + SWITCH_HALO[2];
      }
    }

    // Ceiling (above the wall slice).
    for (let y = 0; y < wallStart; y++) {
      const d = rows[y]!;
      const wx = ox + rdx * d;
      const wy = oy + rdy * d;
      const tu = Math.floor((wx - Math.floor(wx)) * TEX);
      const tv = Math.floor((wy - Math.floor(wy)) * TEX);
      const ti = (Math.min(TEX - 1, tv) * TEX + Math.min(TEX - 1, tu)) * 3;
      shade(wx, wy, 1, 0, 0, -1, out);
      const i = (y * w + x) * 3;
      pixDist[y * w + x] = d * rl;
      rgb[i] = ceilTex[ti]! * out[0]!;
      rgb[i + 1] = ceilTex[ti + 1]! * out[1]!;
      rgb[i + 2] = ceilTex[ti + 2]! * out[2]!;
    }

    // Floor (below the wall slice).
    for (let y = wallEnd + 1; y < VIEW_H; y++) {
      const d = rows[y]!;
      const wx = ox + rdx * d;
      const wy = oy + rdy * d;
      const fx = Math.floor(wx);
      const fy = Math.floor(wy);
      const tu = Math.floor((wx - fx) * TEX);
      const tv = Math.floor((wy - fy) * TEX);
      const fi = Math.min(TEX - 1, tv) * TEX + Math.min(TEX - 1, tu);
      const ti = fi * 3;
      shade(wx, wy, 0, 0, 0, 1, out);
      const i = (y * w + x) * 3;
      pixDist[y * w + x] = d * rl;
      rgb[i] = floorTex[ti]! * out[0]!;
      rgb[i + 1] = floorTex[ti + 1]! * out[1]!;
      rgb[i + 2] = floorTex[ti + 2]! * out[2]!;
      // Scrape marks on the few floor tiles in front of a secret wall.
      const scrape = fx >= 0 && fx < levelW ? scrapes[fy * levelW + fx] : 0;
      if (scrape) {
        const k = SCRAPE_MASKS[scrape]![fi]!;
        rgb[i] = rgb[i]! * k;
        rgb[i + 1] = rgb[i + 1]! * k;
        rgb[i + 2] = rgb[i + 2]! * k;
      }
    }
  }
}
