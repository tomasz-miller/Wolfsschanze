import { NOIR } from './lighting';
import { VIEW_H } from './framebuffer';
import type { Framebuffer } from './framebuffer';

/** Linear light values at or above this saturate (tonemap(8) = 0.99999). */
const X_MAX = 8;
const LUT_N = 8192;
const LUT_SCALE = LUT_N / X_MAX;

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** Dither threshold per Bayer cell, in output levels: -0.5 .. +0.4375, plus 0.5 for rounding via floor. */
const BAYER_OFFSET = new Float32Array(16);
for (let i = 0; i < 16; i++) BAYER_OFFSET[i] = BAYER[i]! / 16 - 0.5 + 0.5;

const LEVELS = NOIR.levels;
const LEVEL_BYTE = new Uint8Array(LEVELS + 1);
for (let i = 0; i <= LEVELS; i++) LEVEL_BYTE[i] = Math.round((i / LEVELS) * 255);

/** Display value 0..1 per linear light: tonemap -> (optional sRGB encode) -> brightness. Rebuilt only when gamma changes. */
const lut = new Float32Array(LUT_N + 1);
let lutGamma = Number.NaN;

/**
 * The approved sketch (variant B) treats the tonemapped value as display-referred, so the default is no extra
 * sRGB encode: encoding lifts the 0.025 ambient to ~0.19 grey and loses the "almost black between lamps" look.
 * Set to true to get a physically-linear pipeline (then retune NOIR.ambient and lamp powers).
 */
const SRGB_ENCODE = false;

function srgbEncode(c: number): number {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

function buildLut(gamma: number): void {
  const inv = 1 / gamma;
  for (let i = 0; i <= LUT_N; i++) {
    const x = i / LUT_SCALE;
    const tone = 1 - Math.exp(-1.4 * x);
    lut[i] = Math.pow(Math.min(1, Math.max(0, SRGB_ENCODE ? srgbEncode(tone) : tone)), inv);
  }
  lut[LUT_N] = 1; // saturated input is pure white
  lutGamma = gamma;
}

/**
 * View rows 0..VIEW_H-1: tonemap 1-exp(-1.4x) -> (SRGB_ENCODE) -> gamma brightness x^(1/gamma) -> Bayer 4x4 dither ->
 * quantize to NOIR.levels per channel -> packed ABGR (little-endian). HUD rows are untouched.
 */
export function postProcess(fb: Framebuffer, gamma: number): void {
  const g = Number.isFinite(gamma) && gamma > 0 ? gamma : 1;
  if (g !== lutGamma) buildLut(g);
  const { w, rgb, out } = fb;
  const q = LEVELS;
  for (let y = 0; y < VIEW_H; y++) {
    const row = (y & 3) << 2;
    let i = y * w;
    let j = i * 3;
    for (let x = 0; x < w; x++, i++, j += 3) {
      const th = BAYER_OFFSET[row + (x & 3)]!;
      let v = rgb[j]! * LUT_SCALE;
      let li = (v > LUT_N ? LUT_N : v > 0 ? v + 0.5 : 0) | 0;
      let l = (lut[li]! * q + th) | 0;
      const r = LEVEL_BYTE[l > q ? q : l]!;
      v = rgb[j + 1]! * LUT_SCALE;
      li = (v > LUT_N ? LUT_N : v > 0 ? v + 0.5 : 0) | 0;
      l = (lut[li]! * q + th) | 0;
      const gg = LEVEL_BYTE[l > q ? q : l]!;
      v = rgb[j + 2]! * LUT_SCALE;
      li = (v > LUT_N ? LUT_N : v > 0 ? v + 0.5 : 0) | 0;
      l = (lut[li]! * q + th) | 0;
      const b = LEVEL_BYTE[l > q ? q : l]!;
      out[i] = (0xff000000 | (b << 16) | (gg << 8) | r) >>> 0;
    }
  }
}
