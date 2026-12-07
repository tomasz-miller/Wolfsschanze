import type { BakedLight } from './bake';
import { VIEW_H } from './framebuffer';
import type { Framebuffer } from './framebuffer';
import { NOIR } from './lighting';
import type { FrameLight } from './lighting';
import { EYE_Z } from './raycast';
import type { Camera } from './raycast';

/**
 * Lamp fixtures: the hardware that holds every wall-mounted lamp (BakedLight.mount), built from a few flat world-space
 * quads with vertical edges, so it foreshortens like a wall and the arm visibly leaves the wall from a side angle.
 * Warm lamp: wall plate, arm and a stepped metal shade over a bare bulb. Red lamp: base plate, collar, glass dome in
 * a wire guard. The bulb glass sits exactly at the light position, where drawLampGlows puts the core and the halo.
 */

type Rgb = readonly [number, number, number];

/** Colours 0..1 like textures (no sRGB decode). */
const METAL_DARK: Rgb = [0.13, 0.135, 0.16];
const METAL: Rgb = [0.27, 0.285, 0.32];
const METAL_RIM: Rgb = [0.42, 0.43, 0.45];
const GLASS_WARM: Rgb = [0.5, 0.47, 0.38];
const GLASS_RED: Rgb = [0.42, 0.06, 0.05];

/** Fixture metal never gets brighter than this factor, so it stays a dark shape against its own lit wall. */
const METAL_LIGHT_MAX = 1.1;
/** Backing metal (the red lamp's plate and collar) may get this bright from the scene... */
const BACKING_LIGHT_MAX = 1.6;
/** ...plus this share of its own lamp's colour while the lamp is on. */
const BACKING_OWN = 0.9;
/** Unlit glass keeps a faint sheen. */
const GLASS_LIGHT_MIN = 0.2;
/** Share of the lamp colour the lit glass emits around the glow core. */
const GLASS_EMIT = 0.9;

/** Parts nearer than this perpendicular distance are skipped. */
const NEAR_CLIP = 0.12;
/** The plate floats this far off the wall face so it never z-fights its wall. */
const PLATE_GAP = 0.01;
/**
 * Opaque parts in front of the bulb (shade, guard) report a depth this much nearer than the bulb, which hides the
 * glow core and halo behind them. Also the slack of the fixture's own depth test against earlier sprite pixels.
 */
export const FIXTURE_COVER = 0.05;
/** Depth written for bulb glass: just behind the lamp, so its own glow is never hidden by float rounding. */
const GLASS_BEHIND = 1e-3;

const enum Role {
  /** Lit metal; reports its true depth. */
  Metal,
  /** Metal right behind the lamp: also catches the lamp's own light, so it reads as a fitting, not a hole. */
  Backing,
  /** Lit metal in front of the bulb: hides the glow. */
  Cover,
  /** Bulb glass: emissive when the lamp is on. */
  Glass,
}

interface Ctx {
  fb: Framebuffer;
  cam: Camera;
  invDet: number;
  /** Metal light factor per channel. */
  mr: number;
  mg: number;
  mb: number;
  /** World vector of one wall height to screen right, for camera-facing boards. */
  ux: number;
  uy: number;
  /** Light on the backing metal: the scene light, less tightly capped, plus the lamp's own light. */
  br: number;
  bg: number;
  bb: number;
  /** Final glass colour. */
  gr: number;
  gg: number;
  gb: number;
}

/**
 * One flat quad with vertical edges from world (ax, ay) to (bx, by), spanning heights z0..z1 (0 = floor, 1 = ceiling).
 * At least one pixel wide and tall. Depth-tested per column against walls and per pixel against sprites; writes
 * rgb, pixDist and spriteDepth.
 */
function quad(c: Ctx, ax: number, ay: number, bx: number, by: number, z0: number, z1: number, col: Rgb, role: Role): void {
  const { fb, cam, invDet } = c;
  const { w, rgb, pixDist, depth, spriteDepth } = fb;
  let rx = ax - cam.pos.x;
  let ry = ay - cam.pos.y;
  let da = invDet * (-cam.planeY * rx + cam.planeX * ry);
  let ta = invDet * (cam.dirY * rx - cam.dirX * ry);
  rx = bx - cam.pos.x;
  ry = by - cam.pos.y;
  let db = invDet * (-cam.planeY * rx + cam.planeX * ry);
  let tb = invDet * (cam.dirY * rx - cam.dirX * ry);
  if (da < NEAR_CLIP || db < NEAR_CLIP) return;
  let xa = (w / 2) * (1 + ta / da);
  let xb = (w / 2) * (1 + tb / db);
  if (xa > xb) {
    let t = xa;
    xa = xb;
    xb = t;
    t = da;
    da = db;
    db = t;
    t = ta;
    ta = tb;
    tb = t;
  }
  let x0 = Math.ceil(xa - 0.5);
  let x1 = Math.ceil(xb - 0.5) - 1;
  if (x1 < x0) x0 = x1 = Math.floor((xa + xb) / 2);
  if (x1 < 0 || x0 >= w) return;
  const span = xb - xa;
  const ia = 1 / da;
  const ib = 1 / db;
  let r: number;
  let g: number;
  let b: number;
  if (role === Role.Glass) {
    r = c.gr;
    g = c.gg;
    b = c.gb;
  } else if (role === Role.Backing) {
    r = col[0] * c.br;
    g = col[1] * c.bg;
    b = col[2] * c.bb;
  } else {
    r = col[0] * c.mr;
    g = col[1] * c.mg;
    b = col[2] * c.mb;
  }
  const half = VIEW_H / 2;
  const eye = cam.z ?? EYE_Z;
  for (let x = Math.max(0, x0); x <= Math.min(w - 1, x1); x++) {
    const t = span > 1e-6 ? Math.min(1, Math.max(0, (x + 0.5 - xa) / span)) : 0.5;
    const d = 1 / (ia + (ib - ia) * t);
    if (depth[x]! < d) continue;
    const scale = VIEW_H / d;
    const yt = half - (z1 - eye) * scale;
    const yb = half - (z0 - eye) * scale;
    let y0 = Math.ceil(yt - 0.5);
    let y1 = Math.ceil(yb - 0.5) - 1;
    if (y1 < y0) y0 = y1 = Math.floor((yt + yb) / 2);
    if (y0 < 0) y0 = 0;
    if (y1 > VIEW_H - 1) y1 = VIEW_H - 1;
    const cameraX = (2 * (x + 0.5)) / w - 1;
    const dist = d * Math.hypot(cam.dirX + cam.planeX * cameraX, cam.dirY + cam.planeY * cameraX);
    const sd = role === Role.Cover ? d - FIXTURE_COVER : role === Role.Glass ? d + GLASS_BEHIND : d;
    for (let y = y0; y <= y1; y++) {
      const p = y * w + x;
      if (spriteDepth[p]! < d - FIXTURE_COVER * 1.2) continue;
      const i = p * 3;
      rgb[i] = r;
      rgb[i + 1] = g;
      rgb[i + 2] = b;
      pixDist[p] = dist;
      spriteDepth[p] = sd;
    }
  }
}

/**
 * Camera-facing quad at (x, y), shifted `off` to screen right, half-width `hw`. Both are in wall heights on screen
 * (a tile is wider than high in the framebuffer), so a board is as wide as a sprite or a glow core of that size.
 */
function board(c: Ctx, x: number, y: number, off: number, hw: number, z0: number, z1: number, col: Rgb, role: Role): void {
  const ax = x + c.ux * (off - hw);
  const ay = y + c.uy * (off - hw);
  quad(c, ax, ay, x + c.ux * (off + hw), y + c.uy * (off + hw), z0, z1, col, role);
}

/** The red lamp's guard bars are drawn only when a tile is at least this many pixels high (about 2.5 tiles away). */
const GUARD_MIN_SCALE = 64;

/** Bulb radius in tiles: the same as the glow core of drawLampGlows. */
const BULB_R = 0.035;

/**
 * Draws the fixture of every wall-mounted lamp, far to near. Call after drawSprites (it reads fb.spriteDepth) and
 * before the fog pass and drawLampGlows. `lights` and `frame` are index-aligned (Baked.lights, frameLights).
 * Lamps without a mount (free-standing, only in unvalidated levels) get no fixture.
 */
export function drawLampFixtures(
  fb: Framebuffer,
  cam: Camera,
  lights: readonly BakedLight[],
  frame: readonly FrameLight[],
  sampleLight: (x: number, y: number) => [number, number, number],
): void {
  const invDet = 1 / (cam.planeX * cam.dirY - cam.dirX * cam.planeY);
  // A step of `a` plane vectors moves a point a * (w / 2) / depth pixels; one wall height is VIEW_H / depth pixels.
  const k = VIEW_H / (fb.w / 2);
  const ux = cam.planeX * k;
  const uy = cam.planeY * k;
  const order: { k: number; d: number }[] = [];
  for (let k = 0; k < lights.length; k++) {
    const l = lights[k]!;
    if (!l.mount) continue;
    const d = invDet * (-cam.planeY * (l.x - cam.pos.x) + cam.planeX * (l.y - cam.pos.y));
    if (d < NEAR_CLIP || d > 40) continue;
    order.push({ k, d });
  }
  order.sort((a, b) => b.d - a.d);
  const c: Ctx = { fb, cam, invDet, ux, uy, mr: 0, mg: 0, mb: 0, br: 0, bg: 0, bb: 0, gr: 0, gg: 0, gb: 0 };

  for (const { k, d } of order) {
    const l = lights[k]!;
    const m = l.mount;
    if (!m) continue;
    const on = frame[k]?.on ?? 0;
    const light = sampleLight(l.x, l.y);
    c.mr = Math.min(METAL_LIGHT_MAX, Math.max(NOIR.minSprite, light[0]));
    c.mg = Math.min(METAL_LIGHT_MAX, Math.max(NOIR.minSprite, light[1]));
    c.mb = Math.min(METAL_LIGHT_MAX, Math.max(NOIR.minSprite, light[2]));
    c.br = Math.min(BACKING_LIGHT_MAX, Math.max(NOIR.minSprite, light[0])) + l.color[0] * on * BACKING_OWN;
    c.bg = Math.min(BACKING_LIGHT_MAX, Math.max(NOIR.minSprite, light[1])) + l.color[1] * on * BACKING_OWN;
    c.bb = Math.min(BACKING_LIGHT_MAX, Math.max(NOIR.minSprite, light[2])) + l.color[2] * on * BACKING_OWN;
    const glass = l.red ? GLASS_RED : GLASS_WARM;
    c.gr = glass[0] * Math.min(1, Math.max(GLASS_LIGHT_MIN, light[0])) + l.color[0] * on * GLASS_EMIT;
    c.gg = glass[1] * Math.min(1, Math.max(GLASS_LIGHT_MIN, light[1])) + l.color[1] * on * GLASS_EMIT;
    c.gb = glass[2] * Math.min(1, Math.max(GLASS_LIGHT_MIN, light[2])) + l.color[2] * on * GLASS_EMIT;

    const { x, y, z } = l;
    // Wall point behind the bulb, and the wall tangent.
    const wx = x - m.nx * (m.dist - PLATE_GAP);
    const wy = y - m.ny * (m.dist - PLATE_GAP);
    const tx = -m.ny;
    const ty = m.nx;

    if (l.red) {
      // A small back plate on the wall (about 1.25 dome widths), a collar out to the lamp, the glass dome, and a
      // wire guard over it. Plate and collar catch the lamp's own light.
      quad(c, wx - tx * 0.041, wy - ty * 0.041, wx + tx * 0.041, wy + ty * 0.041, z - 0.07, z + 0.07, METAL_RIM, Role.Backing);
      quad(c, wx, wy, x - m.nx * 0.02, y - m.ny * 0.02, z - 0.04, z + 0.04, METAL, Role.Backing);
      board(c, x, y, 0, 0.032, z + 0.042, z + 0.058, GLASS_RED, Role.Glass);
      board(c, x, y, 0, 0.05, z - 0.042, z + 0.042, GLASS_RED, Role.Glass);
      board(c, x, y, 0, 0.032, z - 0.058, z - 0.042, GLASS_RED, Role.Glass);
      // Guard bars only while they are thinner than the glass between them.
      if (VIEW_H / d >= GUARD_MIN_SCALE) {
        board(c, x, y, -0.026, 0.004, z - 0.058, z + 0.058, METAL_DARK, Role.Cover);
        board(c, x, y, 0.026, 0.004, z - 0.058, z + 0.058, METAL_DARK, Role.Cover);
      }
      board(c, x, y, 0, 0.04, z + 0.058, z + 0.074, METAL, Role.Cover);
      board(c, x, y, 0, 0.04, z - 0.074, z - 0.058, METAL_DARK, Role.Cover);
    } else {
      // Wall plate, an arm out over the bulb, the bare bulb, and a shallow stepped shade above it.
      const top = z + BULB_R;
      quad(c, wx - tx * 0.035, wy - ty * 0.035, wx + tx * 0.035, wy + ty * 0.035, z - 0.03, top + 0.055, METAL_DARK, Role.Metal);
      quad(c, wx, wy, x, y, top + 0.012, top + 0.04, METAL_DARK, Role.Metal);
      board(c, x, y, 0, 0.022, z + 0.022, top, GLASS_WARM, Role.Glass);
      board(c, x, y, 0, BULB_R, z - 0.022, z + 0.022, GLASS_WARM, Role.Glass);
      board(c, x, y, 0, 0.022, z - BULB_R, z - 0.022, GLASS_WARM, Role.Glass);
      board(c, x, y, 0, 0.03, top + 0.005, top + 0.04, METAL_DARK, Role.Cover);
      board(c, x, y, 0, 0.06, top - 0.006, top + 0.014, METAL_DARK, Role.Cover);
      board(c, x, y, 0, 0.09, top - 0.02, top - 0.006, METAL_DARK, Role.Cover);
      board(c, x, y, 0, 0.12, top - 0.032, top - 0.02, METAL_RIM, Role.Cover);
    }
  }
}
