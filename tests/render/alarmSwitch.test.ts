import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';
import { SCREEN_H, SCREEN_W, TEX, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import { drawWorldGeometry, unlitShade } from '../../src/render/raycast';
import type { ShadeFn } from '../../src/render/raycast';
import { SWITCH_LAMP, buildTextures } from '../../src/render/textures';

const texel = (t: Float32Array, x: number, y: number): [number, number, number] => {
  const i = (y * TEX + x) * 3;
  return [t[i]!, t[i + 1]!, t[i + 2]!];
};
const isRed = (c: [number, number, number]): boolean => c[0] > 0.5 && c[0] > c[1] * 3 && c[0] > c[2] * 3;

/** Bounding box of the texels that are not concrete-coloured (the switch box; its shadow is darkened concrete). */
function boxOf(t: Float32Array) {
  let x0 = TEX;
  let y0 = TEX;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      const a = texel(t, x, y);
      // Concrete is a warm grey (g = 0.97 r, b = 0.9 r); the box is steel blue, red, yellow or neutral.
      const grey = Math.abs(a[2] - a[0] * 0.9) < 0.02 && Math.abs(a[1] - a[0] * 0.97) < 0.02;
      if (grey) continue;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return { x0, y0, x1, y1 };
}

/** Rows (texel y) holding red knob texels left of the lamp column. */
function knobRows(t: Float32Array): number[] {
  const rows: number[] = [];
  for (let y = 0; y < TEX; y++) {
    let n = 0;
    for (let x = 0; x < SWITCH_LAMP.x0 - 1; x++) if (isRed(texel(t, x, y))) n++;
    if (n >= 2) rows.push(y);
  }
  return rows;
}

describe('alarm switch textures', () => {
  const t = buildTextures(1);

  it('has an on texture that differs from the off texture and is deterministic', () => {
    expect(t.alarmSwitchOn).toBeInstanceOf(Float32Array);
    expect(t.alarmSwitchOn.length).toBe(TEX * TEX * 3);
    expect(t.alarmSwitchOn).not.toEqual(t.alarmSwitch);
    expect(buildTextures(1).alarmSwitchOn).toEqual(t.alarmSwitchOn);
    for (const v of t.alarmSwitchOn) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('both states share the concrete around the box', () => {
    for (const [x, y] of [
      [0, 0],
      [31, 31],
      [3, 16],
      [28, 16],
      [16, 2],
      [16, 29],
    ] as const) {
      expect(texel(t.alarmSwitchOn, x, y)).toEqual(texel(t.alarmSwitch, x, y));
    }
  });

  it('the box is about one brick wide, under two brick rows high, centred on the wall', () => {
    const b = boxOf(t.alarmSwitch);
    const w = b.x1 - b.x0 + 1;
    const h = b.y1 - b.y0 + 1;
    expect(w).toBeGreaterThanOrEqual(8);
    expect(w).toBeLessThanOrEqual(10);
    expect(h).toBeGreaterThanOrEqual(12);
    expect(h).toBeLessThanOrEqual(14);
    const cv = (b.y0 + b.y1 + 1) / 2 / TEX;
    expect(cv).toBeGreaterThanOrEqual(0.4);
    expect(cv).toBeLessThanOrEqual(0.6);
    const cu = (b.x0 + b.x1 + 1) / 2 / TEX;
    expect(cu).toBeGreaterThanOrEqual(0.4);
    expect(cu).toBeLessThanOrEqual(0.6);
  });

  it('the lever knob is up while off and down while on', () => {
    const off = knobRows(t.alarmSwitch);
    const on = knobRows(t.alarmSwitchOn);
    expect(off.length).toBeGreaterThanOrEqual(2);
    expect(on.length).toBe(off.length);
    expect(Math.max(...off)).toBeLessThan(TEX / 2);
    expect(Math.min(...on)).toBeGreaterThanOrEqual(TEX / 2);
  });

  it('the signal lamp is dark red while off and bright red while on', () => {
    for (let y = SWITCH_LAMP.y0; y <= SWITCH_LAMP.y1; y++) {
      for (let x = SWITCH_LAMP.x0; x <= SWITCH_LAMP.x1; x++) {
        expect(texel(t.alarmSwitch, x, y)[0]).toBeLessThan(0.35);
        expect(texel(t.alarmSwitchOn, x, y)[0]).toBeGreaterThan(0.9);
      }
    }
  });
});

describe('alarm switch in the world', () => {
  const tex = buildTextures(1);
  const DIM: ShadeFn = (_x, _y, _z, _nx, _ny, _nz, out) => {
    out[0] = 0.05;
    out[1] = 0.05;
    out[2] = 0.05;
  };

  /** Faces the switch in the west wall from 1.5 tiles. */
  function frame(alarm: boolean, shade: ShadeFn) {
    const w = createWorld(
      parseLevel({ id: 't', name: 'T', grid: ['#####', 'A...E', '#####'], objects: [], player: { x: 2.5, y: 1.5, facing: 'W' } }),
      1,
      DEFAULT_LOADOUT,
    );
    w.alarm.active = alarm;
    const fb = createFramebuffer(SCREEN_W, SCREEN_H);
    drawWorldGeometry(fb, w, tex, shade);
    return fb;
  }

  /** Screen pixel showing texel (tx, ty) of the wall straight ahead at distance 1.5; u grows to screen right. */
  function pixelOf(tx: number, ty: number): number {
    const lineH = VIEW_H / 1.5;
    const y = Math.floor(VIEW_H / 2 - lineH / 2 + ((ty + 0.5) / TEX) * lineH);
    const x = Math.floor(SCREEN_W / 2 + (((tx + 0.5) / TEX - 0.5) / 1.5 / 0.66) * (SCREEN_W / 2));
    return y * SCREEN_W + x;
  }

  it('draws the off texture while the alarm is off and the on texture once it is active', () => {
    const lamp = pixelOf(SWITCH_LAMP.x0, SWITCH_LAMP.y1) * 3;
    const off = frame(false, unlitShade);
    const on = frame(true, unlitShade);
    expect(off.rgb[lamp]).toBeLessThan(0.35);
    expect(on.rgb[lamp]).toBeGreaterThan(0.9);
    let diff = 0;
    for (let i = 0; i < VIEW_H * SCREEN_W * 3; i++) if (off.rgb[i] !== on.rgb[i]) diff++;
    expect(diff).toBeGreaterThan(50);
    // Concrete beside the box is the same in both states.
    const side = pixelOf(2, 16) * 3;
    expect(on.rgb[side]).toBe(off.rgb[side]);
  });

  it('the lit signal lamp glows in the dark, the rest of the box does not', () => {
    const lamp = pixelOf(SWITCH_LAMP.x0, SWITCH_LAMP.y1) * 3;
    const face = pixelOf(SWITCH_LAMP.x0, SWITCH_LAMP.y1 + 2) * 3;
    const off = frame(false, DIM);
    const on = frame(true, DIM);
    expect(off.rgb[lamp]).toBeLessThan(0.05);
    expect(on.rgb[lamp]).toBeGreaterThan(0.5);
    expect(on.rgb[lamp]!).toBeGreaterThan(on.rgb[lamp + 1]! * 3);
    expect(on.rgb[face]).toBeLessThan(0.05);
  });
});

describe('alarm switch lighting in alarm', () => {
  it('the box texels around the lit signal lamp pick up a little red, the rest of the box none', () => {
    const tex = buildTextures(1);
    const BLACK: ShadeFn = (_x, _y, _z, _nx, _ny, _nz, out) => {
      out[0] = 0;
      out[1] = 0;
      out[2] = 0;
    };
    const w = createWorld(
      parseLevel({ id: 't', name: 'T', grid: ['#####', 'A...E', '#####'], objects: [], player: { x: 2.5, y: 1.5, facing: 'W' } }),
      1,
      DEFAULT_LOADOUT,
    );
    const at = (tx: number, ty: number): number => {
      const lineH = VIEW_H / 1.5;
      const y = Math.floor(VIEW_H / 2 - lineH / 2 + ((ty + 0.5) / TEX) * lineH);
      const x = Math.floor(SCREEN_W / 2 + (((tx + 0.5) / TEX - 0.5) / 1.5 / 0.66) * (SCREEN_W / 2));
      return (y * SCREEN_W + x) * 3;
    };
    const fb = createFramebuffer(SCREEN_W, SCREEN_H);
    drawWorldGeometry(fb, w, tex, BLACK);
    const ring = at(SWITCH_LAMP.x0 - 1, SWITCH_LAMP.y1 + 1);
    expect(fb.rgb[ring]).toBe(0);
    w.alarm.active = true;
    drawWorldGeometry(fb, w, tex, BLACK);
    expect(fb.rgb[ring]).toBeGreaterThan(0.05);
    expect(fb.rgb[ring]).toBeLessThan(0.2);
    expect(fb.rgb[ring]!).toBeGreaterThan(fb.rgb[ring + 1]! * 4);
    expect(fb.rgb[at(SWITCH_LAMP.x0 - 3, SWITCH_LAMP.y1 + 1)]).toBe(0);
    expect(fb.rgb[at(SWITCH_LAMP.x0, SWITCH_LAMP.y1 + 3)]).toBe(0);
    expect(fb.rgb[at(2, 16)]).toBe(0);
  });

  it('TEST_LEVEL has an alarm-only red lamp on a wall within 1.5 tiles of the alarm switch', async () => {
    const { TEST_LEVEL } = await import('../../src/level/levels');
    const level = parseLevel(TEST_LEVEL);
    const i = level.tiles.indexOf('alarmSwitch');
    const sx = (i % level.width) + 1; // the switch face looks east into the room
    const sy = Math.floor(i / level.width) + 0.5;
    const near = TEST_LEVEL.objects.filter(
      (o) => o.type === 'light' && o.color === 'red' && o.alarmOnly === true && Math.hypot(o.x - sx, o.y - sy) <= 1.5,
    );
    expect(near.length).toBeGreaterThanOrEqual(1);
  });
});
