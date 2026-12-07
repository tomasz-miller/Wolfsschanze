import { describe, expect, it } from 'vitest';
import { drawCrosshair } from '../../src/render/crosshair';
import { textWidth } from '../../src/render/font';
import { SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import { MESSAGE_FADE_SEC, MESSAGE_SEC, MESSAGE_Y, MessageTracker } from '../../src/render/messages';
import type { SimEvent } from '../../src/sim/types';
import { TEXT, lockedText } from '../../src/ui/text';

const BRASS: SimEvent = { t: 'locked', key: 'brass' };
const IRON: SimEvent = { t: 'locked', key: 'iron' };
const LIFT: SimEvent = { t: 'exitLocked' };
const BG = 0xff606060;

function tracked(events: SimEvent[], t = 10): MessageTracker {
  const m = new MessageTracker();
  m.track(events, t);
  return m;
}

describe('MessageTracker', () => {
  it('shows the locked-door and locked-lift texts', () => {
    expect(MESSAGE_SEC).toBe(2.5);
    expect(MESSAGE_FADE_SEC).toBe(0.5);
    expect(tracked([BRASS]).sample(10)?.text).toBe(lockedText('brass'));
    expect(tracked([IRON]).sample(10)?.text).toBe(lockedText('iron'));
    expect(tracked([LIFT]).sample(10)?.text).toBe(TEXT.liftLocked);
    expect(tracked([{ t: 'door', x: 1, y: 1, open: true }]).sample(10)).toBeNull();
    expect(new MessageTracker().sample(0)).toBeNull();
  });

  it('holds full strength, fades over the last 0.5 s and is gone after 2.5 s', () => {
    const m = tracked([BRASS], 10);
    expect(m.sample(10)?.alpha).toBe(1);
    expect(m.sample(11.99)?.alpha).toBe(1);
    expect(m.sample(12.25)?.alpha).toBeCloseTo(0.5, 6);
    expect(m.sample(12.45)?.alpha).toBeCloseTo(0.1, 6);
    expect(m.sample(12.5)).toBeNull();
    expect(m.sample(20)).toBeNull();
  });

  it('replaces the message with a new one, and restarts the timer for the same one', () => {
    const m = tracked([BRASS], 10);
    m.track([LIFT], 11);
    expect(m.sample(11)?.text).toBe(TEXT.liftLocked);
    expect(m.sample(13.4)?.text).toBe(TEXT.liftLocked);
    expect(m.sample(13.5)).toBeNull();
    m.track([LIFT], 13.6);
    m.track([LIFT], 15);
    expect(m.sample(16)?.alpha).toBe(1);
    expect(m.sample(17.49)).not.toBeNull();
    expect(m.sample(17.5)).toBeNull();
    m.track([BRASS, IRON], 20);
    expect(m.sample(20)?.text).toBe(lockedText('iron'));
  });

  it('draws centred in the upper view, clear of the crosshair and the HUD, and fades', () => {
    const fb = createFramebuffer(SCREEN_W, SCREEN_H);
    fb.out.fill(BG);
    drawCrosshair(fb, 'hmg');
    const before = fb.out.slice();
    const m = tracked([BRASS], 10);
    m.draw(fb, 10);
    let minX = SCREEN_W;
    let maxX = -1;
    let n = 0;
    for (let i = 0; i < fb.out.length; i++) {
      if (fb.out[i] === before[i]) continue;
      n++;
      const x = i % SCREEN_W;
      const y = Math.floor(i / SCREEN_W);
      expect(before[i]).toBe(BG); // never over a crosshair pixel
      expect(y).toBeGreaterThanOrEqual(MESSAGE_Y);
      expect(y).toBeLessThan(VIEW_H / 2 - 20);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
    }
    expect(n).toBeGreaterThan(100);
    const w = textWidth(lockedText('brass'));
    expect(minX).toBe(Math.floor((SCREEN_W - w) / 2));
    expect(maxX).toBeLessThanOrEqual(minX + w); // the shadow adds one column
    expect(maxX).toBeGreaterThan(minX + w - 6);

    const half = createFramebuffer(SCREEN_W, SCREEN_H);
    half.out.fill(BG);
    m.draw(half, 12.25);
    const full = fb.out;
    let between = 0;
    for (let i = 0; i < half.out.length; i++) {
      const g = half.out[i]! & 255;
      if (half.out[i] !== BG && g !== (full[i]! & 255)) between++;
    }
    expect(between).toBeGreaterThan(100);
    const after = createFramebuffer(SCREEN_W, SCREEN_H);
    after.out.fill(BG);
    m.draw(after, 13);
    expect(after.out.every((v) => v === BG)).toBe(true);
  });
});
