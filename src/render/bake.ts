import { lightMount } from '../level/lightMount';
import type { LightMount } from '../level/lightMount';
import type { ParsedLevel } from '../level/parse';

/** Lights further than this (in tiles) never contribute to a pixel. */
export const LIGHT_RADIUS = 9;
/** Floor/ceiling visibility cells per tile edge. */
export const SUB = 4;
/** Visibility samples along one wall face. */
export const WALL_SAMPLES = 8;

/** Colour is normalised (max channel 1); `power` is the peak intensity multiplier. */
export interface BakedLight {
  id: number;
  x: number;
  y: number;
  z: number;
  color: [number, number, number];
  alarmOnly: boolean;
  mode: 'steady' | 'flicker' | 'broken';
  power: number;
  /** A red emergency lamp (glass dome) rather than a warm bulb under a shade. */
  red?: boolean;
  /** The wall face the lamp hangs on; null or absent for a free-standing lamp, which gets no fixture. */
  mount?: LightMount | null;
}

export interface Baked {
  lights: BakedLight[];
  /** Per light: SUB*SUB cells per tile, index (cy * width*SUB + cx); 1 = the cell sees the lamp. */
  floorVis: Uint8Array[];
  /**
   * Key (ty*width+tx)*4+face, face 0 = +x, 1 = -x, 2 = +y, 3 = -y (the face's outward normal).
   * Value: per light a byte whose bit s is set when sample s (of WALL_SAMPLES along the face) sees the lamp.
   * Present for every face of a non-empty tile whose neighbour is empty or a door tile (jamb faces).
   */
  wallVis: Map<number, Uint8Array>;
  /** Per tile (ty*width+tx): indices of lights within LIGHT_RADIUS that can see some part of the tile. */
  lightsByTile: Uint16Array[];
}

const WARM = { color: [1, 0.78, 0.5] as [number, number, number], z: 0.9, power: 2.4 };
const RED = { color: [1, 0.12, 0.08] as [number, number, number], z: 0.6, power: 2.0 };

const FACE_NX = [1, -1, 0, 0] as const;
const FACE_NY = [0, 0, 1, -1] as const;
const FACE_OFFSET = 0.02;
const RAY_STEP = 0.06;

export function bakeLighting(level: ParsedLevel): Baked {
  const { width, height, tiles } = level;
  const isOpen = (tx: number, ty: number): boolean =>
    tx >= 0 && ty >= 0 && tx < width && ty < height && tiles[ty * width + tx] === 'empty';

  const isDoor = (tx: number, ty: number): boolean => {
    const t = tx >= 0 && ty >= 0 && tx < width && ty < height ? tiles[ty * width + tx] : undefined;
    return t === 'door' || t === 'brassDoor' || t === 'ironDoor';
  };
  const solidAt = (tx: number, ty: number): boolean =>
    tx >= 0 && ty >= 0 && tx < width && ty < height && tiles[ty * width + tx] !== 'empty';

  // Static line of sight: every non-empty tile (doors included) blocks, except `skipTile` (the door tile a
  // jamb sample starts in).
  const visible = (ax: number, ay: number, bx: number, by: number, skipTile = -1): boolean => {
    const dx = bx - ax;
    const dy = by - ay;
    const n = Math.ceil(Math.hypot(dx, dy) / RAY_STEP);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const cx = Math.floor(ax + dx * t);
      const cy = Math.floor(ay + dy * t);
      if (cy * width + cx === skipTile && cx >= 0 && cx < width) continue;
      if (!isOpen(cx, cy)) return false;
    }
    return true;
  };

  const lights: BakedLight[] = [];
  for (const o of level.source.objects) {
    if (o.type !== 'light') continue;
    const p = o.color === 'red' ? RED : WARM;
    lights.push({
      id: lights.length,
      x: o.x,
      y: o.y,
      z: p.z,
      color: [p.color[0], p.color[1], p.color[2]],
      alarmOnly: o.alarmOnly === true,
      mode: o.mode,
      power: p.power,
      red: o.color === 'red',
      mount: lightMount(level, o.x, o.y),
    });
  }
  const nL = lights.length;

  const vw = width * SUB;
  const vh = height * SUB;
  const r2max = LIGHT_RADIUS * LIGHT_RADIUS;
  const floorVis = lights.map((l) => {
    const m = new Uint8Array(vw * vh);
    const cx0 = Math.max(0, Math.floor((l.x - LIGHT_RADIUS) * SUB));
    const cx1 = Math.min(vw - 1, Math.floor((l.x + LIGHT_RADIUS) * SUB));
    const cy0 = Math.max(0, Math.floor((l.y - LIGHT_RADIUS) * SUB));
    const cy1 = Math.min(vh - 1, Math.floor((l.y + LIGHT_RADIUS) * SUB));
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const wx = (cx + 0.5) / SUB;
        const wy = (cy + 0.5) / SUB;
        if ((wx - l.x) ** 2 + (wy - l.y) ** 2 > r2max) continue;
        if (!isOpen(Math.floor(wx), Math.floor(wy))) continue;
        if (visible(wx, wy, l.x, l.y)) m[cy * vw + cx] = 1;
      }
    }
    return m;
  });

  const wallVis = new Map<number, Uint8Array>();
  for (let ty = 0; ty < height; ty++) {
    for (let tx = 0; tx < width; tx++) {
      if (isOpen(tx, ty)) continue;
      for (let face = 0; face < 4; face++) {
        const nx = FACE_NX[face]!;
        const ny = FACE_NY[face]!;
        const ntx = tx + nx;
        const nty = ty + ny;
        const doorSide = isDoor(ntx, nty);
        if (!isOpen(ntx, nty) && !doorSide) continue;
        // Jamb facing a door tile: samples sit inside the door tile; only lamps on the same side of the door
        // plane (through the tile centre, along its passage axis) can light them.
        const planeX = doorSide && solidAt(ntx, nty - 1) && solidAt(ntx, nty + 1);
        const planeC = doorSide ? (planeX ? ntx : nty) + 0.5 : 0;
        const bits = new Uint8Array(nL);
        for (let k = 0; k < nL; k++) {
          const l = lights[k]!;
          let mask = 0;
          for (let s = 0; s < WALL_SAMPLES; s++) {
            const u = (s + 0.5) / WALL_SAMPLES;
            const px = nx === 0 ? tx + u : tx + (nx > 0 ? 1 + FACE_OFFSET : -FACE_OFFSET);
            const py = ny === 0 ? ty + u : ty + (ny > 0 ? 1 + FACE_OFFSET : -FACE_OFFSET);
            if ((px - l.x) ** 2 + (py - l.y) ** 2 > r2max) continue;
            if (doorSide) {
              const sameSide = ((planeX ? px : py) - planeC) * ((planeX ? l.x : l.y) - planeC) > 0;
              if (!sameSide || !visible(px, py, l.x, l.y, nty * width + ntx)) continue;
              mask |= 1 << s;
            } else if (visible(px, py, l.x, l.y)) mask |= 1 << s;
          }
          bits[k] = mask;
        }
        wallVis.set((ty * width + tx) * 4 + face, bits);
      }
    }
  }

  const lightsByTile: Uint16Array[] = new Array<Uint16Array>(width * height);
  const list: number[] = [];
  for (let ty = 0; ty < height; ty++) {
    for (let tx = 0; tx < width; tx++) {
      list.length = 0;
      const open = isOpen(tx, ty);
      for (let k = 0; k < nL; k++) {
        const l = lights[k]!;
        const dx = tx + 0.5 - l.x;
        const dy = ty + 0.5 - l.y;
        if (dx * dx + dy * dy > (LIGHT_RADIUS + 1) ** 2) continue;
        let any = false;
        if (open) {
          const m = floorVis[k]!;
          for (let sy = 0; sy < SUB && !any; sy++) {
            for (let sx = 0; sx < SUB; sx++) {
              if (m[(ty * SUB + sy) * vw + tx * SUB + sx]) {
                any = true;
                break;
              }
            }
          }
        } else {
          for (let face = 0; face < 4 && !any; face++) {
            if (wallVis.get((ty * width + tx) * 4 + face)?.[k]) any = true;
          }
        }
        if (any) list.push(k);
      }
      lightsByTile[ty * width + tx] = Uint16Array.from(list);
    }
  }

  return { lights, floorVis, wallVis, lightsByTile };
}
