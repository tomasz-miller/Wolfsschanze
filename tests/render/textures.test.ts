import { describe, expect, it } from 'vitest';
import { TEX } from '../../src/render/framebuffer';
import { buildTextures } from '../../src/render/textures';

const KEYS = ['concrete', 'wood', 'steel', 'door', 'brassDoor', 'ironDoor', 'elevator', 'alarmSwitch', 'floor', 'ceiling'] as const;

describe('textures', () => {
  it('doorFrame texture exists', () => {
    const t = buildTextures(1);
    expect(t.doorFrame).toBeInstanceOf(Float32Array);
    expect(t.doorFrame.length).toBe(TEX * TEX * 3);
    expect(t.doorFrame).not.toEqual(t.steel);
    expect(buildTextures(1).doorFrame).toEqual(t.doorFrame);
  });

  it('textures deterministic by seed', () => {
    const a = buildTextures(7);
    const b = buildTextures(7);
    const c = buildTextures(8);
    for (const k of KEYS) expect(a[k]).toEqual(b[k]);
    expect(a.concrete).not.toEqual(c.concrete);
  });

  it('all WallTex have texture', () => {
    const t = buildTextures(1);
    for (const k of KEYS) {
      const tex = t[k];
      expect(tex).toBeInstanceOf(Float32Array);
      expect(tex.length).toBe(TEX * TEX * 3);
      for (const v of tex) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });
});
