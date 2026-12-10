import { describe, expect, it } from 'vitest';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { bakeLighting } from '../../src/render/bake';
import { SCREEN_H, SCREEN_W, createFramebuffer } from '../../src/render/framebuffer';
import { frameLights } from '../../src/render/lighting';
import { drawWorldGeometry, unlitShade } from '../../src/render/raycast';
import { buildTextures } from '../../src/render/textures';
import { triggerAlarm } from '../../src/sim/alarm';
import type { World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step } from '../../src/sim/world';

/** TEST_LEVEL with the player in front of the alarm switch (0,2), facing it. */
function atSwitch(): World {
  const w = createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT);
  w.player.god = true;
  w.player.pos = { x: 1.5, y: 2.5 };
  w.player.angle = Math.PI;
  return w;
}

function view(w: World): Float32Array {
  const fb = createFramebuffer(SCREEN_W, SCREEN_H);
  drawWorldGeometry(fb, w, buildTextures(1), unlitShade);
  return fb.rgb;
}

describe('renderer after the player switches the alarm off', () => {
  it('lamps and the switch texture go back to the alarm-off look', () => {
    const level = parseLevel(TEST_LEVEL);
    const baked = bakeLighting(level);
    const calm = atSwitch();
    const w = atSwitch();
    triggerAlarm(w);
    const red = frameLights(w, baked, 0);
    const alarmView = view(w);
    step(w, { ...IDLE, use: true });
    expect(w.alarm.active).toBe(false);

    const lights = frameLights(w, baked, 0);
    expect(lights).toEqual(frameLights(calm, baked, 0));
    expect(lights).not.toEqual(red);
    TEST_LEVEL.objects
      .filter((o) => o.type === 'light')
      .forEach((o, i) => {
        if (o.type !== 'light' || o.mode === 'broken') return;
        if (o.alarmOnly) expect(lights[i]!.intensity).toBe(0);
        else expect(lights[i]!.intensity).toBeGreaterThan(0);
      });

    const v = view(w);
    expect(v).toEqual(view(calm));
    expect(v).not.toEqual(alarmView);
  });
});
