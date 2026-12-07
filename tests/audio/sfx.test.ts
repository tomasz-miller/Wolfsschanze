import { afterEach, describe, expect, it } from 'vitest';
import { createWebAudioSink } from '../../src/audio/audioSystem';
import { DYING_SAMPLE_GAIN_DB, DYING_SAMPLE_PEAK, trimAndNormalize } from '../../src/audio/samples';
import { RECIPES } from '../../src/audio/sfx';
import { VOICE_HIGHPASS } from '../../src/audio/synth';

/** Recording mock of the part of Web Audio the recipes use: every node, its settings and its connections. */
interface Rec {
  kind: 'osc' | 'biquad' | 'gain' | 'src' | 'out';
  type: string;
  /** Values scheduled on frequency (start value first). */
  freq: number[];
  to: unknown[];
  startAt: number[];
  stopAt: number[];
}

function mockGraph() {
  const nodes: Rec[] = [];
  const params = new Set<unknown>();
  const param = (log?: number[]) => {
    const p = {
      _v: 0,
      get value() {
        return this._v;
      },
      set value(v: number) {
        this._v = v;
        log?.push(v);
      },
      setValueAtTime(v: number) {
        log?.push(v);
      },
      linearRampToValueAtTime(v: number) {
        log?.push(v);
      },
      exponentialRampToValueAtTime(v: number) {
        log?.push(v);
      },
    };
    params.add(p);
    return p;
  };
  const node = (kind: Rec['kind'], extra: object = {}) => {
    const rec: Rec = { kind, type: '', freq: [], to: [], startAt: [], stopAt: [] };
    nodes.push(rec);
    const n = {
      rec,
      gain: param(),
      frequency: param(rec.freq),
      Q: param(),
      playbackRate: param(),
      get type() {
        return rec.type;
      },
      set type(v: string) {
        rec.type = v;
      },
      start(t: number) {
        rec.startAt.push(t);
      },
      stop(t: number) {
        rec.stopAt.push(t);
      },
      connect(t: unknown) {
        rec.to.push(t);
        return t;
      },
      ...extra,
    };
    return n;
  };
  const ctx = {
    sampleRate: 8000,
    createGain: () => node('gain'),
    createBiquadFilter: () => node('biquad'),
    createOscillator: () => node('osc'),
    createBufferSource: () => node('src', { buffer: null }),
    createBuffer: (_c: number, len: number, rate: number) => ({ duration: len / rate, getChannelData: () => new Float32Array(len) }),
  };
  const out = node('out');
  return { ctx: ctx as unknown as BaseAudioContext, out: out as unknown as AudioNode, outNode: out, nodes, params };
}

const near = (list: number[], f: number, tol: number) => list.some((v) => Math.abs(v - f) <= tol);

describe('death cry recipes', () => {
  it('death recipe is a formant voice: band-passes glide from "a" to "o"', () => {
    for (let run = 0; run < 20; run++) {
      const g = mockGraph();
      RECIPES.death(g.ctx, g.out, 0);
      const bands = g.nodes.filter((n) => n.kind === 'biquad' && n.type === 'bandpass' && n.freq.length >= 2);
      // First formant starts open (a: ~730 Hz) and closes (o: ~450 Hz); the second falls from ~1090 to ~800.
      expect(bands.some((b) => b.freq[0]! >= 650 && b.freq[0]! <= 850 && b.freq.at(-1)! >= 380 && b.freq.at(-1)! <= 500)).toBe(true);
      expect(bands.some((b) => b.freq[0]! >= 1000 && b.freq[0]! <= 1300 && b.freq.at(-1)! >= 700 && b.freq.at(-1)! <= 900)).toBe(true);
      expect(bands.some((b) => b.freq[0]! >= 2300 && b.freq[0]! <= 2700)).toBe(true);
    }
  });

  it('death and playerDeath: no oscillator below 150 Hz reaches the output, and the glottis is high-passed', () => {
    expect(VOICE_HIGHPASS).toBeGreaterThanOrEqual(150);
    for (const id of ['death', 'playerDeath'] as const) {
      for (let run = 0; run < 20; run++) {
        const g = mockGraph();
        RECIPES[id](g.ctx, g.out, 0);
        const oscs = g.nodes.filter((n) => n.kind === 'osc');
        // Audible = connected to the output through audio nodes (a connection into a parameter is modulation only).
        const reaches = (n: Rec, seen = new Set<Rec>()): boolean => {
          if (n === g.outNode.rec) return true;
          if (seen.has(n)) return false;
          seen.add(n);
          return n.to.some((t) => !g.params.has(t) && reaches((t as { rec: Rec }).rec, seen));
        };
        const audible = oscs.filter((o) => reaches(o));
        expect(audible).toHaveLength(1); // the glottal source; vibrato and flutter only modulate parameters
        const glottis = audible[0]!;
        expect(glottis.type).toBe('sawtooth');
        for (const f of glottis.freq) expect(f).toBeGreaterThanOrEqual(140);
        const top = Math.max(...glottis.freq);
        expect(top).toBeGreaterThanOrEqual(185);
        expect(top).toBeLessThanOrEqual(320);
        expect(glottis.freq.at(-1)!).toBeLessThan(glottis.freq[0]!); // falling pitch
        // It feeds exactly one node: a high-pass at or above 150 Hz, never the output directly.
        expect(glottis.to).toHaveLength(1);
        const hp = (glottis.to[0] as { rec: Rec }).rec;
        expect(hp.kind).toBe('biquad');
        expect(hp.type).toBe('highpass');
        expect(hp.freq.at(-1)!).toBeGreaterThanOrEqual(150);
        for (const o of oscs) if (o !== glottis) expect(o.freq.every((f) => f < 150)).toBe(true);
        expect(reaches(hp)).toBe(true);
      }
    }
  });

  it('death cry lasts about 0.7-1.1 s and comes in several variants; the player grunt is shorter', () => {
    const lengths = (id: 'death' | 'playerDeath') => {
      const g = mockGraph();
      RECIPES[id](g.ctx, g.out, 0);
      return Math.max(...g.nodes.filter((n) => n.kind === 'osc').flatMap((n) => n.stopAt));
    };
    const cries = Array.from({ length: 60 }, () => lengths('death'));
    for (const d of cries) {
      expect(d).toBeGreaterThan(0.65);
      expect(d).toBeLessThan(1.15);
    }
    expect(Math.max(...cries) - Math.min(...cries)).toBeGreaterThan(0.1);
    expect(lengths('playerDeath')).toBeLessThan(0.5);
  });
});

describe('glass recipe', () => {
  it('recipe exists for glass: bright high-passed noise plus several random high tinkles within ~0.6 s', () => {
    expect(typeof RECIPES.glass).toBe('function');
    const tinkleSets: string[] = [];
    for (let run = 0; run < 10; run++) {
      const g = mockGraph();
      RECIPES.glass(g.ctx, g.out, 0);
      const noise = g.nodes.filter((n) => n.kind === 'src');
      expect(noise.length).toBeGreaterThanOrEqual(2);
      const filters = g.nodes.filter((n) => n.kind === 'biquad');
      expect(filters.length).toBeGreaterThanOrEqual(2);
      for (const f of filters) {
        expect(f.type).toBe('highpass');
        expect(f.freq[0]!).toBeGreaterThanOrEqual(2500);
      }
      const tinkles = g.nodes.filter((n) => n.kind === 'osc');
      expect(tinkles.length).toBeGreaterThanOrEqual(5);
      for (const o of tinkles) for (const f of o.freq) expect(f).toBeGreaterThanOrEqual(2000);
      const end = Math.max(...g.nodes.flatMap((n) => n.stopAt));
      expect(end).toBeGreaterThan(0.35);
      expect(end).toBeLessThan(0.65);
      tinkleSets.push(tinkles.map((o) => Math.round(o.freq[0]!)).join(','));
    }
    expect(new Set(tinkleSets).size).toBeGreaterThan(1); // randomized
  });
});

describe('sample trimming', () => {
  const RATE = 1000;

  it('trims leading and trailing silence with a pre-roll and normalises the peak', () => {
    const data = new Float32Array(2000);
    for (let i = 0; i < 2000; i++) data[i] = 0.004 * Math.sin(i); // noise floor under the threshold
    for (let i = 500; i < 1500; i++) data[i] = 0.1 * Math.sin((i - 500) * 0.3);
    data[900] = -0.13;
    const before = data.slice();
    const out = trimAndNormalize(data, RATE, { threshold: 0.02, preRoll: 0.02, tail: 0.04, peak: 0.9 });
    expect(Array.from(data)).toEqual(Array.from(before)); // non-destructive
    // 1000 samples of sound, 20 of pre-roll, 40 of tail; the edges of the sine sit just under the threshold.
    expect(out.length).toBeGreaterThanOrEqual(1040);
    expect(out.length).toBeLessThanOrEqual(1062);
    let peak = 0;
    for (const v of out) peak = Math.max(peak, Math.abs(v));
    expect(peak).toBeCloseTo(0.9, 5);
    // The pre-roll keeps the quiet lead-in; the sound starts right after it.
    expect(Math.abs(out[0]!)).toBeLessThan(0.05);
    expect(out.slice(20, 40).some((v) => Math.abs(v) > 0.13)).toBe(true);
    // Fade-out: the very end is silent.
    expect(Math.abs(out.at(-1)!)).toBe(0);
  });

  it('keeps a clip that starts at sample 0 and returns silence for an all-quiet clip', () => {
    const loud = new Float32Array(100).fill(0.5);
    const out = trimAndNormalize(loud, RATE, { tail: 0.01 });
    expect(out.length).toBe(100);
    expect(out[0]).toBeCloseTo(0.9, 5);
    const quiet = trimAndNormalize(new Float32Array(100).fill(0.001), RATE);
    expect(Array.from(quiet)).toEqual([0]);
  });
});

describe('web audio sink samples', () => {
  const g = globalThis as { AudioContext?: unknown; fetch?: unknown };
  const original = { ctx: g.AudioContext, fetch: g.fetch };
  afterEach(() => {
    if (original.ctx === undefined) delete g.AudioContext;
    else g.AudioContext = original.ctx;
    g.fetch = original.fetch;
  });

  function fakeAudio(decode: boolean) {
    const counts = { osc: 0, src: 0, fetches: [] as string[] };
    const rates: number[] = [];
    const created: Float32Array[] = [];
    const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} });
    const node = (extra: object = {}): Record<string, unknown> => {
      const n: Record<string, unknown> = {
        gain: param(), frequency: param(), Q: param(), pan: param(), threshold: param(), ratio: param(),
        type: '', start() {}, stop() {}, ...extra,
      };
      n.connect = (t: unknown) => t;
      return n;
    };
    const buffer = (len: number, rate: number, fill = 0) => {
      const data = new Float32Array(len).fill(fill);
      return { length: len, sampleRate: rate, duration: len / rate, getChannelData: () => data };
    };
    class FakeCtx {
      state = 'running';
      currentTime = 0;
      sampleRate = 8000;
      destination = node();
      createGain() { return node(); }
      createBiquadFilter() { return node(); }
      createDynamicsCompressor() { return node(); }
      createStereoPanner() { return node(); }
      createOscillator() { counts.osc++; return node(); }
      createBufferSource() {
        counts.src++;
        const rate = { set value(v: number) { rates.push(v); } };
        return node({ buffer: null, playbackRate: rate });
      }
      createBuffer(_c: number, len: number, rate: number) {
        const b = buffer(len, rate);
        created.push(b.getChannelData());
        return b;
      }
    }
    if (decode) {
      (FakeCtx.prototype as unknown as Record<string, unknown>).decodeAudioData = () => Promise.resolve(buffer(400, 8000, 0.1));
    }
    g.AudioContext = FakeCtx;
    g.fetch = (url: string) => {
      counts.fetches.push(String(url));
      return Promise.resolve({ ok: true, status: 200, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
    };
    return { counts, rates, created };
  }

  it('fetches nothing before unlock and nothing when the context cannot decode', () => {
    const { counts } = fakeAudio(false);
    const sink = createWebAudioSink();
    sink.playSample('dying1', 1, 0, 1, 'death');
    expect(counts).toEqual({ osc: 0, src: 0, fetches: [] });
    sink.unlock();
    expect(counts.fetches).toEqual([]);
  });

  it('falls back to the synthesized cry until the samples are decoded, then plays the recording at the given rate', async () => {
    const { counts, rates } = fakeAudio(true);
    const sink = createWebAudioSink();
    sink.unlock();
    expect(counts.fetches.map((u) => u.split('/').pop())).toEqual(['dying-1.mp3', 'dying-2.mp3', 'dog-dying-1.mp3', 'dog-dying-2.mp3']);
    // Not decoded yet: the fallback recipe runs (it uses oscillators).
    sink.playSample('dying1', 1, 0, 1.03, 'death');
    expect(counts.osc).toBeGreaterThan(0);
    expect(rates).toEqual([]);
    await new Promise((r) => setTimeout(r, 0));
    const osc = counts.osc;
    const src = counts.src;
    sink.playSample('dying2', 0.5, -0.2, 1.03, 'death');
    expect(counts.osc).toBe(osc); // no synthesis this time
    expect(counts.src).toBe(src + 1);
    expect(rates).toEqual([1.03]);
    sink.unlock(); // a second unlock does not fetch again
    expect(counts.fetches).toHaveLength(4);
  });

  it('fetches all four recordings, human cries first, and plays a dog sample once decoded', async () => {
    const { counts, rates } = fakeAudio(true);
    const sink = createWebAudioSink();
    sink.unlock();
    expect(counts.fetches.map((u) => u.split('/').pop())).toEqual(['dying-1.mp3', 'dying-2.mp3', 'dog-dying-1.mp3', 'dog-dying-2.mp3']);
    sink.playSample('dogDying1', 1, 0, 1, 'bark');
    expect(rates).toEqual([]); // not decoded yet: bark recipe
    await new Promise((r) => setTimeout(r, 0));
    sink.playSample('dogDying2', 1, 0, 1.01, 'bark');
    expect(rates).toEqual([1.01]);
  });

  it('recorded death cries are normalised 4 dB below the 0.9 reference peak', async () => {
    expect(DYING_SAMPLE_GAIN_DB).toBe(-4);
    expect(DYING_SAMPLE_PEAK).toBeCloseTo(0.9 * 10 ** (-4 / 20), 6);
    expect(DYING_SAMPLE_PEAK).toBeCloseTo(0.568, 3);
    const { created } = fakeAudio(true);
    const sink = createWebAudioSink();
    sink.unlock();
    await new Promise((r) => setTimeout(r, 0));
    // The four decoded samples are the short buffers (the 2 s noise buffer is not created by loading).
    const decoded = created.filter((d) => d.length <= 400);
    expect(decoded).toHaveLength(4);
    for (const d of decoded) {
      let peak = 0;
      for (const v of d) peak = Math.max(peak, Math.abs(v));
      expect(peak).toBeCloseTo(DYING_SAMPLE_PEAK, 5);
    }
  });
});
