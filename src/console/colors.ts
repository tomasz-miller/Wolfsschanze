import { C, PALETTE } from '../art/palette';
import { BAR, HUD_WARN, ICON_EMPTY, ICON_MISSING, ICON_OWNED, ICON_SELECTED, VALUE, VALUE_IDLE } from '../render/hud';

/** Packed ABGR (as the HUD and `drawText` use it) from 0..255 channels. */
function abgr(r: number, g: number, b: number): number {
  return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
}

/** A palette colour as packed ABGR, like `pal` in render/hud.ts. */
function pal(i: number): number {
  const [r, g, b] = PALETTE[i]!;
  return abgr(r, g, b);
}

/** `rgb(r, g, b)` for a packed ABGR colour (alpha ignored). */
export function cssColor(c: number): string {
  return `rgb(${c & 255}, ${(c >>> 8) & 255}, ${(c >>> 16) & 255})`;
}

const RGB = /^rgb\((\d{1,3}), (\d{1,3}), (\d{1,3})\)$/;

/** The packed ABGR of a `cssColor` string; VALUE for anything else (a pixel-text colour never fails to draw). */
export function abgrFromCss(css: string): number {
  const m = RGB.exec(css);
  if (!m) return VALUE;
  const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (r > 255 || g > 255 || b > 255) return VALUE;
  return abgr(r, g, b);
}

/** The channel-wise midpoint of two packed ABGR colours (rounded), opaque. */
function mid(a: number, b: number): number {
  const ch = (shift: number): number => Math.round((((a >>> shift) & 255) + ((b >>> shift) & 255)) / 2);
  return abgr(ch(0), ch(8), ch(16));
}

/**
 * Secondary text that carries information (latency, outcome details, table headers, labels): halfway between the
 * HUD's idle grey VALUE_IDLE and its VALUE ink, rgb(159, 153, 140), over 4.5:1 on the card panel. VALUE_IDLE itself
 * is too dark for text there (about 2.5:1) and stays for decoration only.
 */
export const VALUE_SECONDARY = mid(VALUE_IDLE, VALUE);

/**
 * The console's colours, all the game's own: the HUD bar as background, its pale numbers as ink, the icon greys for
 * bars, a midpoint of two HUD greys for secondary text, HUD_WARN for losses and deaths, and the key colours for the
 * two A/B arms (A brass, B iron).
 */
export const COLORS = {
  bg: BAR,
  /** Cards and panels: one step up from the bar. */
  panel: abgr(42, 38, 33),
  /** The HUD's top line. */
  line: abgr(74, 67, 56),
  ink: VALUE,
  inkBright: ICON_SELECTED,
  /** Decoration only (the status lamp's glow); text uses inkSecondary. */
  inkDim: VALUE_IDLE,
  inkSecondary: VALUE_SECONDARY,
  bar: ICON_OWNED,
  barTrack: ICON_MISSING,
  muted: ICON_EMPTY,
  warn: HUD_WARN,
  armA: pal(C.brass),
  armB: pal(C.iron),
} as const;

/** CSS custom properties (`--bg`, `--ink-bright`, …) for console.css, set on the root element by main.ts. */
export function cssVars(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(COLORS)) out[`--${k.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`)}`] = cssColor(v);
  return out;
}
