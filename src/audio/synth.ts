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

export type Formants = readonly [number, number, number];

export interface VoiceOpts {
  dur: number;
  peak: number;
  /** Glottal pitch at the start of the cry and at its end (Hz). */
  f0: number;
  f0End: number;
  /** Vowel formant centres (Hz) at the start and at the end. */
  from: Formants;
  to: Formants;
  /** Depth (0..1) of the amplitude flutter that builds up in the tail. */
  gurgle?: number;
  delay?: number;
}

const FORMANT_Q: Formants = [6, 9, 10];
const FORMANT_GAIN: Formants = [1, 0.6, 0.3];
/** Everything below this is cut before the formants, so the raw glottal fundamental never dominates. */
export const VOICE_HIGHPASS = 160;
/** Make-up gain: a sawtooth through narrow band-passes loses most of its level. */
const VOICE_MAKEUP = 3.2;

/**
 * Sung/cried vowel: a jittered sawtooth "glottis" with vibrato plus a little breath noise, high-passed and fed through
 * three parallel formant band-passes that glide from one vowel to another. Strong attack, held, then a dying tail with
 * an optional flutter.
 */
export function voice(ctx: BaseAudioContext, out: AudioNode, t0: number, o: VoiceOpts): void {
  const start = t0 + (o.delay ?? 0);
  const end = start + o.dur;
  const rise = 0.05;

  // Glottal source: pitch scoops up into the cry, then falls in small jittered steps.
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  const f = osc.frequency;
  f.setValueAtTime(o.f0 * 0.88, start);
  f.linearRampToValueAtTime(o.f0, start + rise);
  const steps = Math.max(4, Math.round(o.dur / 0.05));
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    const base = o.f0 * Math.pow(o.f0End / o.f0, Math.pow(k, 1.6));
    f.linearRampToValueAtTime(base * jitter(0.02), start + rise + (o.dur - rise) * k);
  }
  const vib = ctx.createOscillator();
  vib.frequency.value = 5.5 * jitter(0.1);
  const vibDepth = ctx.createGain();
  vibDepth.gain.value = o.f0 * 0.018;
  vib.connect(vibDepth).connect(osc.frequency);

  // Breath mixed into the source so the vowel is not a clean synth tone.
  const breath = ctx.createBufferSource();
  breath.buffer = noiseBuffer(ctx);
  const breathGain = ctx.createGain();
  breathGain.gain.value = 0.1;

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = VOICE_HIGHPASS;
  hp.Q.value = 0.7;
  osc.connect(hp);
  breath.connect(breathGain).connect(hp);

  // Amplitude: hard attack, held, then an exponential dying tail.
  const env = ctx.createGain();
  const peak = o.peak * VOICE_MAKEUP;
  env.gain.setValueAtTime(0.0001, start);
  env.gain.linearRampToValueAtTime(peak, start + 0.02);
  env.gain.linearRampToValueAtTime(peak * 0.75, start + o.dur * 0.4);
  env.gain.exponentialRampToValueAtTime(peak * 0.03, end - 0.03);
  env.gain.linearRampToValueAtTime(0.0001, end);

  // Parallel formants gliding from the first vowel to the second.
  for (let i = 0; i < 3; i++) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = FORMANT_Q[i]!;
    bp.frequency.setValueAtTime(o.from[i]!, start);
    bp.frequency.setValueAtTime(o.from[i]!, start + o.dur * 0.25);
    bp.frequency.exponentialRampToValueAtTime(o.to[i]!, start + o.dur * 0.7);
    const g = ctx.createGain();
    g.gain.value = FORMANT_GAIN[i]!;
    hp.connect(bp).connect(g).connect(env);
  }

  // Gurgle: a fast tremolo that fades in over the tail.
  const trem = ctx.createGain();
  trem.gain.value = 1;
  const flutter = ctx.createOscillator();
  flutter.frequency.value = 24 * jitter(0.2);
  const flutterDepth = ctx.createGain();
  flutterDepth.gain.setValueAtTime(0, start);
  flutterDepth.gain.setValueAtTime(0, start + o.dur * 0.45);
  flutterDepth.gain.linearRampToValueAtTime(o.gurgle ?? 0, end);
  flutter.connect(flutterDepth).connect(trem.gain);
  env.connect(trem).connect(out);

  for (const src of [osc, vib, flutter]) {
    src.start(start);
    src.stop(end + 0.02);
  }
  breath.start(start, noiseOffset(breath.buffer.duration, o.dur));
  breath.stop(end + 0.02);
}

/** Random multiplier in [1 - amount, 1 + amount]. */
export function jitter(amount: number): number {
  return 1 + (Math.random() * 2 - 1) * amount;
}
