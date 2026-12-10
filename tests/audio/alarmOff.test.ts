import { describe, expect, it } from 'vitest';
import { routeEvents, type AudioSink, type SfxId } from '../../src/audio/audioSystem';
import { RECIPES } from '../../src/audio/sfx';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';

function fakeSink() {
  const plays: { id: SfxId; gain: number; pan: number }[] = [];
  const loops: { id: 'siren'; on: boolean }[] = [];
  const sink: AudioSink = {
    play: (id, gain, pan) => void plays.push({ id, gain, pan }),
    playSample: () => undefined,
    loop: (id, on) => void loops.push({ id, on }),
    setVolume: () => undefined,
    unlock: () => undefined,
  };
  return { sink, plays, loops };
}

describe('alarm off audio', () => {
  it('alarmOff stops the siren loop and plays the switch clunk at the player', () => {
    const w = createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT);
    const { sink, plays, loops } = fakeSink();
    routeEvents([{ t: 'alarmOff' }], w, sink);
    expect(loops).toEqual([{ id: 'siren', on: false }]);
    expect(plays).toEqual([{ id: 'switch', gain: 1, pan: 0 }]);
  });

  it('the switch clunk is short, with no saw or square oscillators and no pitch glides', () => {
    const oscs: { type: string; freqs: number[]; ramps: number }[] = [];
    let end = 0;
    const param = (rec?: { freqs: number[]; ramps: number }) => ({
      value: 0,
      setValueAtTime(v: number) {
        rec?.freqs.push(v);
      },
      linearRampToValueAtTime() {
        if (rec) rec.ramps++;
      },
      exponentialRampToValueAtTime() {
        if (rec) rec.ramps++;
      },
    });
    const node = (extra: object = {}): Record<string, unknown> => {
      const n: Record<string, unknown> = {
        gain: param(),
        frequency: param(),
        Q: param(),
        type: '',
        start() {},
        stop(t: number) {
          end = Math.max(end, t);
        },
        ...extra,
      };
      n.connect = (t: unknown) => t;
      return n;
    };
    const ctx = {
      sampleRate: 8000,
      createGain: () => node(),
      createBiquadFilter: () => node(),
      createBufferSource: () => node({ buffer: null }),
      createBuffer: (_c: number, len: number, rate: number) => ({ duration: len / rate, getChannelData: () => new Float32Array(len) }),
      createOscillator: () => {
        const rec = { type: '', freqs: [] as number[], ramps: 0 };
        oscs.push(rec);
        const n = node({ frequency: param(rec) });
        Object.defineProperty(n, 'type', {
          get: () => rec.type,
          set: (v: string) => {
            rec.type = v;
          },
        });
        return n;
      },
    };
    RECIPES.switch(ctx as unknown as BaseAudioContext, node() as unknown as AudioNode, 0);
    expect(oscs.length).toBeGreaterThan(0);
    for (const o of oscs) {
      expect(['sine', 'triangle']).toContain(o.type);
      expect(o.ramps).toBe(0);
      for (const f of o.freqs) expect(f).toBeGreaterThanOrEqual(150);
    }
    expect(end).toBeGreaterThan(0.08);
    expect(end).toBeLessThan(0.35);
  });
});
