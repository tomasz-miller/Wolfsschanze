// Low-level Web Audio helpers for the SFX recipes. Nothing here touches the
// AudioContext at import time, so the module loads fine in Node tests.

export type Rand = () => number;

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

/** One shared 2 s white-noise buffer per context. */
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let buf = noiseCache.get(ctx);
  if (!buf) {
    buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseCache.set(ctx, buf);
  }
  return buf;
}

/** Random start offset into a noise buffer so that offset + dur never runs past its end. */
export function noiseOffset(bufferDur: number, dur: number, rand: Rand = Math.random): number {
  return rand() * Math.max(0, bufferDur - dur - 0.02);
}

/** Linear attack to `peak`, then exponential decay to silence over `dur`. */
export function envelope(g: GainNode, t0: number, attack: number, peak: number, dur: number): void {
  const p = g.gain;
  p.setValueAtTime(0.0001, t0);
  p.linearRampToValueAtTime(peak, t0 + attack);
  p.exponentialRampToValueAtTime(0.0001, t0 + dur);
}

export interface NoiseOpts {
  dur: number;
  peak: number;
  attack?: number;
  filter?: BiquadFilterType;
  freq?: number;
  freqEnd?: number;
  q?: number;
  /** Start offset into the burst relative to t0. */
  delay?: number;
}

/** Filtered noise burst with an attack/decay envelope. */
export function noiseBurst(ctx: BaseAudioContext, out: AudioNode, t0: number, o: NoiseOpts): void {
  const start = t0 + (o.delay ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  const f = ctx.createBiquadFilter();
  f.type = o.filter ?? 'lowpass';
  f.frequency.setValueAtTime(o.freq ?? 2000, start);
  if (o.freqEnd !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), start + o.dur);
  f.Q.value = o.q ?? 0.7;
  const g = ctx.createGain();
  envelope(g, start, o.attack ?? 0.003, o.peak, o.dur);
  src.connect(f).connect(g).connect(out);
  src.start(start, noiseOffset(src.buffer.duration, o.dur));
  src.stop(start + o.dur + 0.02);
}

export interface ToneOpts {
  dur: number;
  peak: number;
  type?: OscillatorType;
  freq: number;
  freqEnd?: number;
  attack?: number;
  delay?: number;
  /** Optional low-pass to soften harsh waveforms. */
  lowpass?: number;
}

/** Oscillator voice with optional exponential pitch glide and envelope. */
export function tone(ctx: BaseAudioContext, out: AudioNode, t0: number, o: ToneOpts): void {
  const start = t0 + (o.delay ?? 0);
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.freq, start);
  if (o.freqEnd !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), start + o.dur);
  const g = ctx.createGain();
  envelope(g, start, o.attack ?? 0.004, o.peak, o.dur);
  let node: AudioNode = osc;
  if (o.lowpass !== undefined) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = o.lowpass;
    node = osc.connect(f);
  }
  node.connect(g).connect(out);
  osc.start(start);
  osc.stop(start + o.dur + 0.02);
}

/** Random multiplier in [1 - amount, 1 + amount]. */
export function jitter(amount: number): number {
  return 1 + (Math.random() * 2 - 1) * amount;
}
