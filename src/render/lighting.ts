import type { LightState, SimEvent, World } from '../sim/types';
import { SUB, WALL_SAMPLES } from './bake';
import type { Baked, BakedLight } from './bake';
import { VIEW_H } from './framebuffer';
import type { Framebuffer } from './framebuffer';
import { EYE_Z } from './raycast';
import type { Camera, ShadeFn } from './raycast';

/** Visual constants of the approved "noir in a bunker" look (sketch variant B). */
export const NOIR = {
  ambient: 0.025,
  falloff: 0.55,
  fog: [0.008, 0.008, 0.01],
  fogDensity: 0.1,
  scatter: 0.18,
  levels: 20,
  minSprite: 0.12,
} as const;

/** Faint red ambient while the alarm is on. */
const ALARM_AMBIENT: readonly [number, number, number] = [0.03, 0.006, 0.006];
/** Pulse of the red alarm lamps, in Hz. */
const ALARM_PULSE_HZ = 0.5;
/** The pulse swings between ALARM_PULSE_FLOOR and 1 of a red lamp's peak (Task 16 fix 1: was 0.1, too dark). */
const ALARM_PULSE_FLOOR = 0.5;
/**
 * While the alarm is on, warm lamps keep shining at this fraction of their calm intensity (flicker and broken as
 * calm). Owner decision 2026-12-08 ("Przygaszone ciepłe 25%"): with the warm lamps off, level 1's guard-room doors
 * vanished in black during the alarm.
 */
export const ALARM_WARM_LEVEL = 0.25;

export interface DynLight {
  x: number;
  y: number;
  color: [number, number, number];
  intensity: number;
  radius: number;
}

/** Light as evaluated for one frame (index-aligned with Baked.lights). */
export interface FrameLight {
  x: number;
  y: number;
  z: number;
  color: [number, number, number];
  /** Scalar intensity incl. flicker/pulse; 0 = off. */
  intensity: number;
  /** Brightness relative to the lamp's peak (0..1), drives the bulb glow. */
  on: number;
}

function hash(n: number): number {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

/** Flicker factor in (0,1]: pure function of time, light id and amount. */
function flick(t: number, i: number, amt: number): number {
  const f = Math.floor(t * 14);
  let v = 1 - amt * 0.25 * hash(f + i * 3.1);
  const burst = hash(Math.floor(t * 0.7) + i * 5.7) < amt * 0.6;
  if (burst && hash(f * 0.37 + i * 17.3) < 0.5) v *= 0.08;
  return v;
}

/**
 * Intensity of a lamp: 0 when broken, flicker for faulty lamps, 0.5 Hz pulse for red alarm lamps (off while the alarm
 * is off), warm lamps at ALARM_WARM_LEVEL of their calm value while it is on.
 */
export function lightIntensity(l: BakedLight, state: LightState, alarm: boolean, timeSec: number): number {
  if (l.mode === 'broken' || state.broken) return 0;
  if (l.alarmOnly && !alarm) return 0;
  const amt = l.mode === 'flicker' ? 0.9 : l.alarmOnly ? 0 : 0.1;
  let v = flick(timeSec, l.id, amt);
  if (l.alarmOnly) {
    const mid = (1 + ALARM_PULSE_FLOOR) / 2;
    v *= mid + (1 - mid) * Math.sin(2 * Math.PI * ALARM_PULSE_HZ * timeSec + l.id * 0.9);
  }
  return alarm && !l.alarmOnly ? v * l.power * ALARM_WARM_LEVEL : v * l.power;
}

export function frameLights(world: World, baked: Baked, timeSec: number): FrameLight[] {
  const alarm = world.alarm.active;
  const res: FrameLight[] = [];
  for (const l of baked.lights) {
    const state = world.lights[l.id] ?? { id: l.id, broken: false };
    const intensity = lightIntensity(l, state, alarm, timeSec);
    res.push({ x: l.x, y: l.y, z: l.z, color: l.color, intensity, on: l.power > 0 ? intensity / l.power : 0 });
  }
  return res;
}

/** Lights that matter for in-fog scatter around the camera: those with a view of the camera tile. */
export function scatterLights(cam: Camera, baked: Baked, frame: FrameLight[], width: number): FrameLight[] {
  const ti = Math.floor(cam.pos.y) * width + Math.floor(cam.pos.x);
  const idx = baked.lightsByTile[ti];
  const res: FrameLight[] = [];
  if (!idx) return res;
  for (let j = 0; j < idx.length; j++) {
    const fl = frame[idx[j]!];
    if (fl && fl.intensity > 0) res.push(fl);
  }
  return res;
}

const DYN_Z = 0.5;
const NO_LIGHTS = new Uint16Array(0);

/**
 * Per-frame shader: ambient + baked-visibility lamps (+ unshadowed dynamic lights).
 * Walls get Lambert against the full 3D direction to the lamp (so a lamp hanging close to its own wall makes a
 * pool of light around itself, not a floor-to-ceiling stripe) and a per-face visibility sample; floor/ceiling use
 * the SUB-cell map.
 * The returned function caches the per-column part of the wall light (calls of one wall column share wx, wy, n).
 */
export function makeShade(world: World, baked: Baked, dyn: readonly DynLight[], timeSec: number): ShadeFn {
  const { lights, floorVis, wallVis, lightsByTile } = baked;
  const n = lights.length;
  const frame = frameLights(world, baked, timeSec);
  const lr = new Float32Array(n);
  const lg = new Float32Array(n);
  const lb = new Float32Array(n);
  const lx = new Float32Array(n);
  const ly = new Float32Array(n);
  const lz = new Float32Array(n);
  const act = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    const f = frame[k]!;
    lr[k] = f.color[0] * f.intensity;
    lg[k] = f.color[1] * f.intensity;
    lb[k] = f.color[2] * f.intensity;
    lx[k] = f.x;
    ly[k] = f.y;
    lz[k] = f.z;
    act[k] = f.intensity > 0 ? 1 : 0;
  }
  const amb = world.alarm.active ? ALARM_AMBIENT : ([NOIR.ambient, NOIR.ambient, NOIR.ambient] as const);
  const width = world.level.width;
  const height = world.level.height;
  const vw = width * SUB;
  const vh = height * SUB;
  const K = NOIR.falloff;

  const nd = Math.min(4, dyn.length);
  const dx0 = new Float32Array(4);
  const dy0 = new Float32Array(4);
  const dr = new Float32Array(4);
  const dg = new Float32Array(4);
  const db = new Float32Array(4);
  const drad2 = new Float32Array(4);
  for (let j = 0; j < nd; j++) {
    const d = dyn[j]!;
    dx0[j] = d.x;
    dy0[j] = d.y;
    dr[j] = d.color[0] * d.intensity;
    dg[j] = d.color[1] * d.intensity;
    db[j] = d.color[2] * d.intensity;
    drad2[j] = d.radius * d.radius;
  }

  // Column cache for walls.
  const cK = new Uint16Array(n);
  const cW = new Float32Array(n);
  const cD2 = new Float32Array(n);
  let cN = 0;
  let cWx = Number.NaN;
  let cWy = Number.NaN;
  let cNx = 0;
  let cNy = 0;

  return (wx, wy, wz, nx, ny, nz, out) => {
    let r: number;
    let g: number;
    let b: number;
    const tx = Math.floor(nz === 0 ? wx - nx * 0.01 : wx);
    const ty = Math.floor(nz === 0 ? wy - ny * 0.01 : wy);
    const inside = tx >= 0 && ty >= 0 && tx < width && ty < height;
    const ti = ty * width + tx;

    if (nz === 0) {
      r = amb[0];
      g = amb[1];
      b = amb[2];
      if (wx !== cWx || wy !== cWy || nx !== cNx || ny !== cNy) {
        cWx = wx;
        cWy = wy;
        cNx = nx;
        cNy = ny;
        cN = 0;
        if (inside) {
          const face = nx > 0 ? 0 : nx < 0 ? 1 : ny > 0 ? 2 : 3;
          // A moving pushwall is hit on a non-solid tile: no baked entry, treat as fully visible.
          // A solid face without an entry sees no lamp (ambient only).
          const wv = wallVis.get(ti * 4 + face);
          const solid = world.level.tiles[ti] !== 'empty';
          const along = nx !== 0 ? wy : wx;
          const s = Math.min(WALL_SAMPLES - 1, Math.floor((along - Math.floor(along)) * WALL_SAMPLES));
          const px = wx + nx * 0.02;
          const py = wy + ny * 0.02;
          const idx = solid && wv === undefined ? NO_LIGHTS : lightsByTile[ti]!;
          for (let j = 0; j < idx.length; j++) {
            const k = idx[j]!;
            if (act[k] === 0) continue;
            if (wv !== undefined && ((wv[k]! >> s) & 1) === 0) continue;
            const ldx = lx[k]! - px;
            const ldy = ly[k]! - py;
            // Distance of the lamp in front of the face: the Lambert numerator (the height difference is added per pixel).
            const front = ldx * nx + ldy * ny;
            if (front <= 0) continue;
            cK[cN] = k;
            cW[cN] = front;
            cD2[cN] = ldx * ldx + ldy * ldy;
            cN++;
          }
        }
      }
      for (let j = 0; j < cN; j++) {
        const k = cK[j]!;
        const dz = lz[k]! - wz;
        const d2 = cD2[j]! + dz * dz;
        const a = cW[j]! / (Math.sqrt(d2) * (1 + K * d2));
        r += lr[k]! * a;
        g += lg[k]! * a;
        b += lb[k]! * a;
      }
    } else {
      const ceil = nz < 0;
      const am = ceil ? 0.8 : 1;
      r = amb[0] * am;
      g = amb[1] * am;
      b = amb[2] * am;
      if (inside) {
        const vx = Math.min(vw - 1, Math.max(0, Math.floor(wx * SUB)));
        const vy = Math.min(vh - 1, Math.max(0, Math.floor(wy * SUB)));
        const vi = vy * vw + vx;
        const idx = lightsByTile[ti]!;
        for (let j = 0; j < idx.length; j++) {
          const k = idx[j]!;
          if (act[k] === 0 || floorVis[k]![vi] === 0) continue;
          const ex = lx[k]! - wx;
          const ey = ly[k]! - wy;
          const h2 = ex * ex + ey * ey;
          let a: number;
          if (!ceil) {
            const z = lz[k]!;
            const d2 = h2 + z * z;
            a = z / Math.sqrt(d2) / (1 + K * d2);
          } else {
            const z = Math.max(0.1, 1 - lz[k]!);
            const d2 = h2 + z * z;
            a = (0.3 + (0.7 * z) / Math.sqrt(d2)) / (1 + K * d2);
          }
          r += lr[k]! * a;
          g += lg[k]! * a;
          b += lb[k]! * a;
        }
      }
    }

    for (let j = 0; j < nd; j++) {
      const ex = dx0[j]! - wx;
      const ey = dy0[j]! - wy;
      const h2 = ex * ex + ey * ey;
      if (h2 >= drad2[j]!) continue;
      const ez = DYN_Z - wz;
      const d2 = h2 + ez * ez;
      const d = Math.sqrt(d2) || 1e-3;
      const dot = nz === 0 ? (ex * nx + ey * ny) / d : Math.abs(ez) / d;
      if (dot <= 0) continue;
      const fade = 1 - h2 / drad2[j]!;
      const a = (dot * fade) / (1 + K * d2);
      r += dr[j]! * a;
      g += dg[j]! * a;
      b += db[j]! * a;
    }

    out[0] = r;
    out[1] = g;
    out[2] = b;
  };
}

/** Fog amount 1-exp(-density*dist) as a table with 1/16 steps up to 64 tiles. */
const FOG_STEPS = 16;
const FOG_N = 64 * FOG_STEPS;
const FOG_LUT = new Float32Array(FOG_N + 1);
for (let i = 0; i <= FOG_N; i++) FOG_LUT[i] = 1 - Math.exp((-NOIR.fogDensity * i) / FOG_STEPS);

function fogAmount(dist: number): number {
  const x = dist * FOG_STEPS;
  if (!(x < FOG_N)) return FOG_LUT[FOG_N]!;
  const i = x | 0;
  const f = x - i;
  return FOG_LUT[i]! + (FOG_LUT[i + 1]! - FOG_LUT[i]!) * f;
}

const scatter = new Float32Array(3);

/** Sum of lamp light around the ray point at distance `md` from the camera (1/(1+1.2 d^2) falloff). */
function scatterSum(
  cam: Camera,
  ux: number,
  uy: number,
  md: number,
  lights: readonly { x: number; y: number; color: [number, number, number]; intensity: number }[],
): void {
  const mx = cam.pos.x + ux * md;
  const my = cam.pos.y + uy * md;
  let sr = 0;
  let sg = 0;
  let sb = 0;
  for (let k = 0; k < lights.length; k++) {
    const l = lights[k]!;
    const dx = l.x - mx;
    const dy = l.y - my;
    const a = (1 / (1 + 1.2 * (dx * dx + dy * dy))) * l.intensity;
    sr += l.color[0] * a;
    sg += l.color[1] * a;
    sb += l.color[2] * a;
  }
  scatter[0] = sr;
  scatter[1] = sg;
  scatter[2] = sb;
}

/** Scatter sample distance in 1/16 tile steps: half the pixel distance, at most 4 tiles out. */
function scatterStep(dist: number): number {
  return (Math.min(dist, 8) * 8 + 0.5) | 0;
}

const SCATTER_K = NOIR.scatter * 0.3;

/**
 * In-place fog + in-scatter on pixel `i` (pixel index; rgb offset is i*3) at Euclidean distance `dist`
 * along the unit ray (ux, uy). Scatter samples the lamps at the ray's midpoint (at most 4 tiles out).
 */
export function applyFogAndScatter(
  rgb: Float32Array,
  i: number,
  dist: number,
  cam: Camera,
  ux: number,
  uy: number,
  lights: readonly { x: number; y: number; color: [number, number, number]; intensity: number }[],
): void {
  const f = fogAmount(dist);
  let sr = 0;
  let sg = 0;
  let sb = 0;
  if (lights.length > 0) {
    scatterSum(cam, ux, uy, scatterStep(dist) / 16, lights);
    sr = scatter[0]!;
    sg = scatter[1]!;
    sb = scatter[2]!;
  }
  const j = i * 3;
  rgb[j] = rgb[j]! * (1 - f) + (NOIR.fog[0] + sr * SCATTER_K) * f;
  rgb[j + 1] = rgb[j + 1]! * (1 - f) + (NOIR.fog[1] + sg * SCATTER_K) * f;
  rgb[j + 2] = rgb[j + 2]! * (1 - f) + (NOIR.fog[2] + sb * SCATTER_K) * f;
}

/**
 * Fog + scatter over all view rows using fb.pixDist; `lights` should be the per-frame scatter list.
 * Same maths as applyFogAndScatter, but the scatter sum is reused while a column's sample step is unchanged.
 */
export function applyFogPass(fb: Framebuffer, cam: Camera, lights: readonly FrameLight[]): void {
  const { w, rgb, pixDist } = fb;
  const hasLights = lights.length > 0;
  const f0 = NOIR.fog[0];
  const f1 = NOIR.fog[1];
  const f2 = NOIR.fog[2];
  for (let x = 0; x < w; x++) {
    const cameraX = (2 * (x + 0.5)) / w - 1;
    const rdx = cam.dirX + cam.planeX * cameraX;
    const rdy = cam.dirY + cam.planeY * cameraX;
    const rl = Math.hypot(rdx, rdy);
    const ux = rdx / rl;
    const uy = rdy / rl;
    let lastStep = -1;
    let sr = 0;
    let sg = 0;
    let sb = 0;
    for (let y = 0; y < VIEW_H; y++) {
      const idx = y * w + x;
      const dist = pixDist[idx]!;
      if (hasLights) {
        const step = scatterStep(dist);
        if (step !== lastStep) {
          lastStep = step;
          scatterSum(cam, ux, uy, step / 16, lights);
          sr = scatter[0]! * SCATTER_K;
          sg = scatter[1]! * SCATTER_K;
          sb = scatter[2]! * SCATTER_K;
        }
      }
      const f = fogAmount(dist);
      const nf = 1 - f;
      const j = idx * 3;
      rgb[j] = rgb[j]! * nf + (f0 + sr) * f;
      rgb[j + 1] = rgb[j + 1]! * nf + (f1 + sg) * f;
      rgb[j + 2] = rgb[j + 2]! * nf + (f2 + sb) * f;
    }
  }
}

/** Bulb core + soft additive halo around every lit lamp, occluded by wall depth and sprite pixels, dimmed by fog. */
export function drawLampGlows(fb: Framebuffer, cam: Camera, lights: readonly FrameLight[]): void {
  const { w, rgb, depth, spriteDepth } = fb;
  const invDet = 1 / (cam.planeX * cam.dirY - cam.dirX * cam.planeY);
  const eye = cam.z ?? EYE_Z;
  for (let k = 0; k < lights.length; k++) {
    const l = lights[k]!;
    if (l.intensity <= 0) continue;
    const dx = l.x - cam.pos.x;
    const dy = l.y - cam.pos.y;
    const tX = invDet * (cam.dirY * dx - cam.dirX * dy);
    const tY = invDet * (-cam.planeY * dx + cam.planeX * dy);
    if (tY < 0.2 || tY > 40) continue;
    const sx = (w / 2) * (1 + tX / tY);
    const sy = VIEW_H / 2 - ((l.z - eye) * VIEW_H) / tY;
    const rc = Math.max(1, (VIEW_H / tY) * 0.035);
    const R = rc * (4 + NOIR.scatter * 6);
    const fogk = Math.exp(-NOIR.fogDensity * tY);
    const on = Math.max(0.12, l.on);
    const coreR = (0.6 + l.color[0] * 0.6) * on;
    const coreG = (0.6 + l.color[1] * 0.6) * on;
    const coreB = (0.6 + l.color[2] * 0.6) * on;
    const hr = l.color[0] * l.intensity;
    const hg = l.color[1] * l.intensity;
    const hb = l.color[2] * l.intensity;
    const px0 = Math.max(0, Math.floor(sx - R));
    const px1 = Math.min(w - 1, Math.floor(sx + R));
    const py0 = Math.max(0, Math.floor(sy - R));
    const py1 = Math.min(VIEW_H - 1, Math.floor(sy + R));
    for (let px = px0; px <= px1; px++) {
      if (depth[px]! < tY) continue;
      for (let py = py0; py <= py1; py++) {
        const ddx = px + 0.5 - sx;
        const ddy = py + 0.5 - sy;
        const d = Math.sqrt(ddx * ddx + ddy * ddy);
        if (d > R) continue;
        if (spriteDepth[py * w + px]! < tY) continue;
        const i = (py * w + px) * 3;
        if (d < rc) {
          rgb[i] = coreR;
          rgb[i + 1] = coreG;
          rgb[i + 2] = coreB;
        } else {
          const t = 1 - d / R;
          const a = t * t * 0.35 * fogk;
          rgb[i] = rgb[i]! + hr * a;
          rgb[i + 1] = rgb[i + 1]! + hg * a;
          rgb[i + 2] = rgb[i + 2]! + hb * a;
        }
      }
    }
  }
}

/** Muzzle flashes: a short unshadowed warm-white light per `shot` event. */
const FLASH_TICKS = 3;
const FLASH_MAX = 4;

export class FlashTracker {
  private flashes: { x: number; y: number; start: number }[] = [];

  trackFlashes(events: readonly SimEvent[], tick: number): void {
    for (const e of events) {
      if (e.t === 'shot') this.flashes.push({ x: e.pos.x, y: e.pos.y, start: tick });
    }
    this.flashes = this.flashes.filter((f) => tick - f.start < FLASH_TICKS).slice(-FLASH_MAX);
  }

  /** Lights alive at `tick` (newest wins, max 4). */
  activeDynLights(tick: number): DynLight[] {
    const res: DynLight[] = [];
    for (const f of this.flashes) {
      if (tick - f.start < 0 || tick - f.start >= FLASH_TICKS) continue;
      res.push({ x: f.x, y: f.y, color: [1, 0.9, 0.7], intensity: 3, radius: 4 });
    }
    return res.slice(-FLASH_MAX);
  }
}
