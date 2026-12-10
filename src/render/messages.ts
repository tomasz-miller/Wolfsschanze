import type { SimEvent } from '../sim/types';
import { TEXT, lockedText } from '../ui/text';
import { drawText, textWidth } from './font';
import { SCREEN_W } from './framebuffer';
import type { Framebuffer } from './framebuffer';

/** How long a message stays on screen, and the last part of that over which it fades out (seconds of render time). */
export const MESSAGE_SEC = 2.5;
export const MESSAGE_FADE_SEC = 0.5;
/** Top row of the message text: high in the view, clear of the crosshair (row 80), the weapon and the HUD. */
export const MESSAGE_Y = 24;
const INK = 0xffc6d6e0; // ABGR: pale warm white (224, 214, 198)
const SHADOW = 0xff0a0b0c; // ABGR: near black, 1 px down and right

/** What the message line shows at a given time: its text and opacity 0..1. */
export interface MessageMark {
  text: string;
  alpha: number;
}

/**
 * In-game messages for the player. Feed it each tick's drained sim events with the render time: `locked` shows the
 * key the door needs, `exitLocked` that the lift is locked. A new message replaces the old one; the same one again
 * restarts its timer.
 */
export class MessageTracker {
  private text: string | null = null;
  private start = -Infinity;
  /** The one mark handed out by `sample`, so a frame allocates nothing. */
  private readonly mark: MessageMark = { text: '', alpha: 0 };

  track(events: readonly SimEvent[], timeSec: number): void {
    for (const e of events) {
      const text = e.t === 'locked' ? lockedText(e.key) : e.t === 'exitLocked' ? TEXT.liftLocked : null;
      if (text === null) continue;
      this.text = text;
      this.start = timeSec;
    }
  }

  /** Shows `text` from render time `t`, like a message from the sim (the dev cheats confirm with it). */
  show(text: string, timeSec: number): void {
    this.text = text;
    this.start = timeSec;
  }

  /** The message at render time `t`, or null. The returned object is reused by the next call: read it, do not keep it. */
  sample(t: number): MessageMark | null {
    if (this.text === null) return null;
    const left = this.start + MESSAGE_SEC - t;
    if (left <= 0) return null;
    this.mark.text = this.text;
    this.mark.alpha = Math.min(1, left / MESSAGE_FADE_SEC);
    return this.mark;
  }

  /** Draws the message at render time `t` into the packed output, centred, with a 1 px shadow; after postProcess. */
  draw(fb: Framebuffer, t: number): void {
    const m = this.sample(t);
    if (!m) return;
    const x = Math.floor((SCREEN_W - textWidth(m.text)) / 2);
    drawText(fb, x + 1, MESSAGE_Y + 1, m.text, SHADOW, 1, m.alpha);
    drawText(fb, x, MESSAGE_Y, m.text, INK, 1, m.alpha);
  }
}
