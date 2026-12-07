export const SCREEN_W = 320;
export const SCREEN_H = 184;
export const VIEW_H = 160;
export const HUD_H = 24;
/** Texture edge length in texels (all textures are TEX x TEX). */
export const TEX = 32;

export interface Framebuffer {
  w: number;
  h: number;
  /** Linear float RGB, w*h*3. */
  rgb: Float32Array;
  /** Packed ABGR output (filled by later tasks). */
  out: Uint32Array;
  /** Perpendicular wall distance per column. */
  depth: Float32Array;
  /** Euclidean camera distance of every written pixel (perpendicular distance times ray length). */
  pixDist: Float32Array;
  /** Perpendicular camera distance of the nearest opaque sprite pixel, w*h; Infinity where no sprite was drawn. Reset by drawSprites. */
  spriteDepth: Float32Array;
}

export function createFramebuffer(w: number, h: number): Framebuffer {
  return {
    w,
    h,
    rgb: new Float32Array(w * h * 3),
    out: new Uint32Array(w * h),
    depth: new Float32Array(w),
    pixDist: new Float32Array(w * h),
    spriteDepth: new Float32Array(w * h).fill(Infinity),
  };
}
