// Recorded samples (the enemy death cries, human and dog). Nothing here touches fetch or an AudioContext at import time; the
// sink calls loadSamples() from unlock(), and the pure helper below is what the Node tests exercise.

export type SampleId = 'dying1' | 'dying2' | 'dogDying1' | 'dogDying2';

/** The recorded enemy death cries; routing picks one at random. */
export const DYING_SAMPLES: readonly SampleId[] = ['dying1', 'dying2'];

/** The recorded dog death cries; a dying dog picks one at random. */
export const DOG_DYING_SAMPLES: readonly SampleId[] = ['dogDying1', 'dogDying2'];

/**
 * Level of the recorded death cries relative to a 0.9 peak, in dB. Tomasz found them a touch too loud next to the
 * synthesized effects at 0 dB; this is the one knob for it.
 */
export const DYING_SAMPLE_GAIN_DB = -4;
/** Peak the recorded death cries are normalised to at decode time. */
export const DYING_SAMPLE_PEAK = 0.9 * 10 ** (DYING_SAMPLE_GAIN_DB / 20);

export interface TrimOpts {
  /** Absolute level that counts as sound. */
  threshold?: number;
  /** Seconds kept before the first sample over the threshold. */
  preRoll?: number;
  /** Seconds kept after the last sample over the threshold; the fade-out runs over this tail. */
  tail?: number;
  /** Peak level after normalisation. */
  peak?: number;
}

/**
 * Returns a copy of `data` without leading and trailing silence, peak-normalised, with a short linear fade-out.
 * The input is left untouched. A clip that never reaches the threshold comes back as one silent sample.
 */
export function trimAndNormalize(data: Float32Array, sampleRate: number, opts: TrimOpts = {}): Float32Array {
  const threshold = opts.threshold ?? 0.02;
  const preRoll = Math.round((opts.preRoll ?? 0.02) * sampleRate);
  const tail = Math.round((opts.tail ?? 0.04) * sampleRate);
  const target = opts.peak ?? 0.9;
  let first = -1;
  let last = -1;
  let max = 0;
  for (let i = 0; i < data.length; i++) {
    const a = Math.abs(data[i]!);
    if (a > max) max = a;
    if (a >= threshold) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) return new Float32Array(1);
  const start = Math.max(0, first - preRoll);
  const end = Math.min(data.length, last + 1 + tail);
  const out = data.slice(start, end);
  const k = target / max;
  const fade = Math.min(tail, out.length);
  for (let i = 0; i < out.length; i++) {
    const left = out.length - 1 - i;
    out[i] = out[i]! * k * (left < fade ? left / fade : 1);
  }
  return out;
}

function sampleUrl(id: SampleId): string {
  // Literal `new URL(..., import.meta.url)` forms so Vite bundles the files as assets.
  switch (id) {
    case 'dying1':
      return new URL('./dying-1.mp3', import.meta.url).href;
    case 'dying2':
      return new URL('./dying-2.mp3', import.meta.url).href;
    case 'dogDying1':
      return new URL('./dog-dying-1.mp3', import.meta.url).href;
    case 'dogDying2':
      return new URL('./dog-dying-2.mp3', import.meta.url).href;
  }
}

async function loadOne(ctx: BaseAudioContext, id: SampleId): Promise<AudioBuffer> {
  const res = await fetch(sampleUrl(id));
  if (!res.ok) throw new Error(`sample ${id}: HTTP ${res.status}`);
  const decoded = await ctx.decodeAudioData(await res.arrayBuffer());
  const mono = trimAndNormalize(decoded.getChannelData(0), decoded.sampleRate, { peak: DYING_SAMPLE_PEAK });
  const buf = ctx.createBuffer(1, mono.length, decoded.sampleRate);
  buf.getChannelData(0).set(mono);
  return buf;
}

/**
 * Fetches and decodes every sample into `into` (trimmed and normalised in memory; the files are not modified).
 * A sample that fails to load is simply left out, and the sink falls back to the synthesized recipe.
 */
export function loadSamples(ctx: BaseAudioContext, into: Map<SampleId, AudioBuffer>): void {
  if (typeof fetch !== 'function' || typeof ctx.decodeAudioData !== 'function') return;
  for (const id of [...DYING_SAMPLES, ...DOG_DYING_SAMPLES]) {
    loadOne(ctx, id).then(
      (buf) => void into.set(id, buf),
      () => undefined,
    );
  }
}
