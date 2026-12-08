import { describe, expect, it } from 'vitest';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';
import type { World } from '../../src/sim/types';
import { bakeLighting } from '../../src/render/bake';
import type { BakedLight } from '../../src/render/bake';
import {
  FlashTracker,
  NOIR,
  applyFogAndScatter,
  applyFogPass,
  lightIntensity,
  makeShade,
} from '../../src/render/lighting';
import { createFramebuffer, VIEW_H } from '../../src/render/framebuffer';
import { cameraFromPlayer } from '../../src/render/raycast';
import { levelOf } from './helpers';

const warm: BakedLight = { id: 0, x: 1.5, y: 1.5, z: 0.9, color: [1, 0.78, 0.5], alarmOnly: false, mode: 'steady', power: 2.4 };
const red: BakedLight = { id: 1, x: 3.5, y: 1.5, z: 0.6, color: [1, 0.12, 0.08], alarmOnly: true, mode: 'steady', power: 2.0 };

describe('lightIntensity', () => {
  it('broken lamp has zero intensity', () => {
    expect(lightIntensity({ ...warm, mode: 'broken' }, { id: 0, broken: false }, false, 1.3)).toBe(0);
    expect(lightIntensity(warm, { id: 0, broken: true }, false, 1.3)).toBe(0);
    expect(lightIntensity(warm, { id: 0, broken: false }, false, 1.3)).toBeGreaterThan(0);
  });

  it('alarm disables warm and enables red', () => {
    const st = { id: 0, broken: false };
    expect(lightIntensity(warm, st, true, 2)).toBe(0.25 * lightIntensity(warm, st, false, 2));
    expect(lightIntensity(red, st, true, 2)).toBeGreaterThan(0);
    expect(lightIntensity(red, st, false, 2)).toBe(0);
    expect(lightIntensity(warm, st, false, 2)).toBeGreaterThan(0);
  });

  it('red pulse is 0.5 Hz', () => {
    const st = { id: 1, broken: false };
    const a = lightIntensity(red, st, true, 0.3);
    expect(lightIntensity(red, st, true, 2.3)).toBeCloseTo(a, 6);
    let lo = Infinity;
    let hi = 0;
    for (let t = 0; t < 2; t += 0.05) {
      const v = lightIntensity(red, st, true, t);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    expect(hi / lo).toBeGreaterThan(1.5);
  });

  it('red pulse never falls below half its peak (Task 16 fix 1)', () => {
    const st = { id: 1, broken: false };
    let lo = Infinity;
    let hi = 0;
    for (let t = 0; t < 2; t += 0.001) {
      const v = lightIntensity(red, st, true, t);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    expect(hi).toBeCloseTo(red.power, 3);
    expect(lo / hi).toBeCloseTo(0.5, 3);
  });

  it('flicker deterministic for same time', () => {
    const fl: BakedLight = { ...warm, mode: 'flicker' };
    const st = { id: 0, broken: false };
    const vals = new Set<number>();
    for (let t = 0; t < 20; t += 0.07) {
      expect(lightIntensity(fl, st, false, t)).toBe(lightIntensity(fl, st, false, t));
      vals.add(lightIntensity(fl, st, false, t));
    }
    expect(vals.size).toBeGreaterThan(5);
  });
});

describe('lightIntensity in alarm (warm lamps dim to a quarter, owner decision 2026-12-08)', () => {
  const st = { id: 0, broken: false };
  it('a steady warm lamp gives 0.25 of its calm value at the same time', () => {
    for (const t of [0, 0.37, 1.3, 2, 7.9]) {
      const calm = lightIntensity(warm, st, false, t);
      expect(calm).toBeGreaterThan(0);
      expect(lightIntensity(warm, st, true, t)).toBe(0.25 * calm);
    }
  });
  it('a flickering warm lamp flickers at 0.25 of its calm value', () => {
    const fl: BakedLight = { ...warm, mode: 'flicker' };
    for (let t = 0; t < 10; t += 0.13) {
      expect(lightIntensity(fl, st, true, t)).toBe(0.25 * lightIntensity(fl, st, false, t));
    }
  });
  it('a broken warm lamp stays 0 in alarm', () => {
    expect(lightIntensity({ ...warm, mode: 'broken' }, st, true, 1.3)).toBe(0);
    expect(lightIntensity(warm, { id: 0, broken: true }, true, 1.3)).toBe(0);
  });
  it('red alarm-only lamps are unchanged: off when calm, the same pulse in alarm', () => {
    const rs = { id: 1, broken: false };
    // Values of the pulse before this change, at four times.
    const pulse: [number, number][] = [
      [0, 1.8916634548137417],
      [0.4, 1.91662376907197],
      [1.1, 1.031461897070465],
      [1.7, 1.4787674884995172],
    ];
    for (const [t, v] of pulse) {
      expect(lightIntensity(red, rs, false, t)).toBe(0);
      expect(lightIntensity(red, rs, true, t)).toBeCloseTo(v, 12);
    }
  });
});

function worldWith(grid: string[], lights: { x: number; y: number }[], extra?: object): World {
  return createWorld(levelOf(grid, lights, extra as never), 1, DEFAULT_LOADOUT);
}

const TWO_ROOMS = ['#########', '#...#...#', '#########'];
const out = new Float32Array(3);

describe('makeShade', () => {
  it('makeShade gives ambient only in darkness', () => {
    const w = worldWith(TWO_ROOMS, [{ x: 1.5, y: 1.5 }]);
    const shade = makeShade(w, bakeLighting(w.level), [], 0);
    shade(6.5, 1.5, 0, 0, 0, 1, out); // floor in the unlit room
    expect(out[0]).toBeCloseTo(NOIR.ambient, 6);
    expect(out[1]).toBeCloseTo(NOIR.ambient, 6);
    expect(out[2]).toBeCloseTo(NOIR.ambient, 6);
  });

  it('lit floor is brighter and warm tinted', () => {
    const w = worldWith(TWO_ROOMS, [{ x: 1.5, y: 1.5 }]);
    const shade = makeShade(w, bakeLighting(w.level), [], 0.001);
    shade(2.5, 1.5, 0, 0, 0, 1, out);
    expect(out[0]).toBeGreaterThan(NOIR.ambient * 2);
    expect(out[0]!).toBeGreaterThan(out[2]!);
  });

  it('walls: lit face is lit, the face turned away stays ambient', () => {
    const w = worldWith(TWO_ROOMS, [{ x: 1.5, y: 1.5 }]);
    const shade = makeShade(w, bakeLighting(w.level), [], 0.001);
    shade(4, 1.5, 0.5, -1, 0, 0, out); // -x face of divider, looks at the lamp
    expect(out[0]).toBeGreaterThan(NOIR.ambient * 2);
    shade(5, 1.5, 0.5, 1, 0, 0, out); // +x face, other room
    expect(out[0]).toBeCloseTo(NOIR.ambient, 6);
  });

  it('alarm swaps warm lamps for red ambient and red lamps', () => {
    const w = worldWith(TWO_ROOMS, [{ x: 1.5, y: 1.5 }]);
    const baked = bakeLighting(w.level);
    makeShade(w, baked, [], 0)(2.5, 1.5, 0, 0, 0, 1, out);
    const calm0 = out[0]!;
    const calm1 = out[1]!;
    w.alarm.active = true;
    let shade = makeShade(w, baked, [], 0);
    shade(2.5, 1.5, 0, 0, 0, 1, out);
    expect(out[0]).toBeCloseTo(0.03 + 0.25 * (calm0 - NOIR.ambient), 6);
    expect(out[1]).toBeCloseTo(0.006 + 0.25 * (calm1 - NOIR.ambient), 6);

    const w2 = worldWith(TWO_ROOMS, [{ x: 1.5, y: 1.5 }], { color: 'red', alarmOnly: true });
    w2.alarm.active = true;
    shade = makeShade(w2, bakeLighting(w2.level), [], 0.5);
    shade(2.5, 1.5, 0, 0, 0, 1, out);
    expect(out[0]).toBeGreaterThan(0.1);
    expect(out[0]!).toBeGreaterThan(out[1]! * 4);
  });

  it('dynamic light brightens nearby floor without shadows and not beyond radius', () => {
    const w = worldWith(TWO_ROOMS, [{ x: 1.5, y: 1.5 }]);
    const dyn = [{ x: 6.5, y: 1.5, color: [1, 1, 1] as [number, number, number], intensity: 3, radius: 4 }];
    const shade = makeShade(w, bakeLighting(w.level), dyn, 0);
    shade(6.5, 1.5, 0, 0, 0, 1, out);
    expect(out[0]).toBeGreaterThan(0.5);
    shade(1.5, 1.5, 0, 0, 0, 1, out); // 5 tiles away: outside radius 4
    expect(out[0]).toBeGreaterThan(NOIR.ambient); // still the real lamp
    const far = makeShade(w, bakeLighting(w.level), [{ ...dyn[0]!, x: 100 }], 0);
    far(6.5, 1.5, 0, 0, 0, 1, out);
    expect(out[0]).toBeCloseTo(NOIR.ambient, 6);
  });
});

describe('applyFogAndScatter', () => {
  it('far pixel converges to fog colour, near pixel keeps its colour', () => {
    const w = worldWith(TWO_ROOMS, []);
    const cam = cameraFromPlayer(w.player);
    const rgb = new Float32Array([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
    applyFogAndScatter(rgb, 0, 0.01, cam, 1, 0, []);
    applyFogAndScatter(rgb, 1, 200, cam, 1, 0, []);
    expect(rgb[0]).toBeCloseTo(0.5, 2);
    expect(rgb[3]).toBeCloseTo(NOIR.fog[0], 2);
    expect(rgb[5]).toBeCloseTo(NOIR.fog[2], 2);
  });

  it('scatter adds light in fog near a lamp', () => {
    const w = worldWith(TWO_ROOMS, []);
    const cam = cameraFromPlayer(w.player);
    const a = new Float32Array([0, 0, 0]);
    const b = new Float32Array([0, 0, 0]);
    applyFogAndScatter(a, 0, 8, cam, 1, 0, []);
    applyFogAndScatter(b, 0, 8, cam, 1, 0, [{ x: 3.5, y: 1.5, color: [1, 0.78, 0.5], intensity: 2.4 }]);
    expect(b[0]).toBeGreaterThan(a[0]! + 0.01);
  });
});

describe('FlashTracker', () => {
  const shot = { t: 'shot', by: 'player', weapon: 'pistol', pos: { x: 2, y: 3 } } as never;

  it('muzzle flash lasts 3 ticks', () => {
    const ft = new FlashTracker();
    ft.trackFlashes([shot], 10);
    expect(ft.activeDynLights(10)).toHaveLength(1);
    expect(ft.activeDynLights(11)).toHaveLength(1);
    expect(ft.activeDynLights(12)).toHaveLength(1);
    expect(ft.activeDynLights(13)).toHaveLength(0);
    const l = ft.activeDynLights(10)[0]!;
    expect([l.x, l.y]).toEqual([2, 3]);
    expect(l.intensity).toBeGreaterThan(0);
  });

  it('ignores non-shot events and keeps max 4 newest', () => {
    const ft = new FlashTracker();
    ft.trackFlashes([{ t: 'alarm' } as never], 1);
    expect(ft.activeDynLights(1)).toHaveLength(0);
    for (let i = 0; i < 6; i++) {
      ft.trackFlashes([{ t: 'shot', by: 'player', weapon: 'pistol', pos: { x: i, y: 0 } } as never], 5);
    }
    const act = ft.activeDynLights(5);
    expect(act).toHaveLength(4);
    expect(act.map((l) => l.x).sort()).toEqual([2, 3, 4, 5]);
  });
});

describe('door jambs', () => {
  const DOOR = ['#######', '#..#..#', '#..D..#', '#..#..#', '#######'];
  const jamb = (x: number, shade: ReturnType<typeof makeShade>) => {
    shade(x, 2.0, 0.5, 0, 1, 0, out); // +y face of wall tile (3,1), looking into the door tile
    return out[0]!;
  };

  it('jamb next to closed door is not lit through the door', () => {
    const w = worldWith(DOOR, [{ x: 1.5, y: 2.5 }]);
    const shade = makeShade(w, bakeLighting(w.level), [], 0.001);
    expect(jamb(3.8, shade)).toBeCloseTo(NOIR.ambient, 6); // corridor-side half, lamp is behind the door
  });

  it('jamb lit from its own side', () => {
    const w = worldWith(DOOR, [{ x: 1.5, y: 2.5 }]);
    const shade = makeShade(w, bakeLighting(w.level), [], 0.001);
    expect(jamb(3.2, shade)).toBeGreaterThan(NOIR.ambient * 1.1);
  });
});

describe('applyFogPass', () => {
  it('applyFogPass matches applyFogAndScatter', () => {
    const w = worldWith(TWO_ROOMS, []);
    const cam = cameraFromPlayer(w.player);
    const fb = createFramebuffer(8, 200);
    let seed = 7;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < fb.rgb.length; i++) fb.rgb[i] = rnd();
    for (let i = 0; i < fb.pixDist.length; i++) fb.pixDist[i] = rnd() * 20;
    const lights = [
      { x: 2.5, y: 1.5, z: 0.9, color: [1, 0.78, 0.5] as [number, number, number], intensity: 2.4, on: 1 },
      { x: 3.5, y: 0.5, z: 0.6, color: [1, 0.12, 0.08] as [number, number, number], intensity: 1.5, on: 1 },
    ];
    const ref = fb.rgb.slice();
    for (let x = 0; x < 8; x++) {
      const cx = (2 * (x + 0.5)) / 8 - 1;
      const rdx = cam.dirX + cam.planeX * cx;
      const rdy = cam.dirY + cam.planeY * cx;
      const rl = Math.hypot(rdx, rdy);
      for (let y = 0; y < VIEW_H; y++) applyFogAndScatter(ref, y * 8 + x, fb.pixDist[y * 8 + x]!, cam, rdx / rl, rdy / rl, lights);
    }
    applyFogPass(fb, cam, lights);
    let maxDiff = 0;
    for (let i = 0; i < 8 * VIEW_H * 3; i++) maxDiff = Math.max(maxDiff, Math.abs(fb.rgb[i]! - ref[i]!));
    expect(maxDiff).toBeLessThan(1e-6);
  });
});

describe('makeShade wall Lambert uses the 3D direction to the lamp', () => {
  const ROOM = ['#####', '#...#', '#...#', '#...#', '#...#', '#####'];
  const K = NOIR.falloff;
  const POWER = 2.4;
  /** A moment at which lamp 0 is not in a flicker dip (steady lamps still flicker by up to 2.5%). */
  const T = 2;

  it('a lamp 0.12 off its own wall lights a pool around itself, not a floor-to-ceiling stripe', () => {
    // Warm lamp at z 0.9 on the north wall (face y = 1); samples on that face straight behind the lamp.
    const w = worldWith(ROOM, [{ x: 2.5, y: 1.12 }]);
    const shade = makeShade(w, bakeLighting(w.level), [], T);
    shade(2.5, 1, 0.9, 0, 1, 0, out);
    const atLamp = out[0]!;
    shade(2.5, 1, 0.1, 0, 1, 0, out);
    const nearFloor = out[0]!;
    // The 2D Lambert (direction without the height difference) gives a ratio of about 1.4 here.
    expect(atLamp / nearFloor).toBeGreaterThan(2);
    expect(atLamp).toBeGreaterThan(1.5);
    expect(nearFloor).toBeGreaterThan(NOIR.ambient);
  });

  it('a lamp far from the wall lights it about as before', () => {
    // Lamp 2 tiles in front of the north wall. The light distance is measured from the shaded point 0.02 off the face.
    const w = worldWith(ROOM, [{ x: 2.5, y: 3 }]);
    const shade = makeShade(w, bakeLighting(w.level), [], T);
    const flick0 = (() => {
      shade(2.5, 1, 0.9, 0, 1, 0, out);
      return (out[0]! - NOIR.ambient) / (POWER / (1 + K * 1.98 * 1.98));
    })();
    // At the lamp's own height the 3D and the 2D term are the same: Lambert 1, only falloff (and the steady flicker).
    expect(flick0).toBeGreaterThan(0.97);
    expect(flick0).toBeLessThanOrEqual(1.0001);
    // Lower on the wall the old 2D term would give flick0 * POWER / (1 + K * d2); the 3D one is 2% under it (1.98 / hypot(1.98, 0.4)).
    shade(2.5, 1, 0.5, 0, 1, 0, out);
    const d2 = 1.98 * 1.98 + 0.4 * 0.4;
    const twoD = (flick0 * POWER) / (1 + K * d2);
    const got = out[0]! - NOIR.ambient;
    expect(got / twoD).toBeGreaterThan(0.97);
    expect(got / twoD).toBeLessThan(0.995);
  });
});
