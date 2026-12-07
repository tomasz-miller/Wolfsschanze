import { describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS } from '../../src/game/options';
import { DEATH_TEXT_SEC, deathCam } from '../../src/render/deathCam';
import { ANY_KEY_GUARD_SEC, enterFromPlay, enterScreen, initialUi, uiKey, uiPointer } from '../../src/ui/menu';

const T0 = 100;
const playing = () => enterScreen(initialUi({ ...DEFAULT_OPTIONS }, true, T0 - 5), 'playing', T0 - 5);

describe('the death screen waits for the death camera (Task 18d)', () => {
  it('appears when its text does, so a key or click before the text plus the guard does nothing', () => {
    const ui = enterFromPlay(playing(), 'dead', T0);
    expect(ui.screen).toBe('dead');
    expect(ui.since).toBeCloseTo(T0 + DEATH_TEXT_SEC, 12);
    // The text shows when the screen counts as appeared (up to float rounding of since - T0).
    expect(deathCam(ui.since - T0 + 1e-9).textVisible).toBe(true);
    expect(deathCam(ui.since - T0 - 0.01).textVisible).toBe(false);
    for (const t of [T0 + 0.1, T0 + ANY_KEY_GUARD_SEC + 0.01, T0 + DEATH_TEXT_SEC, T0 + DEATH_TEXT_SEC + ANY_KEY_GUARD_SEC - 0.01]) {
      expect(uiKey(ui, 'KeyW', false, t), `key ${t - T0}`).toEqual({ ui, action: null });
      expect(uiPointer(ui, 160, 90, true, t), `click ${t - T0}`).toEqual({ ui, action: null });
    }
    const late = T0 + DEATH_TEXT_SEC + ANY_KEY_GUARD_SEC + 0.01;
    const key = uiKey(ui, 'KeyW', false, late);
    expect([key.ui.screen, key.action]).toEqual(['playing', 'anyKey']);
    const click = uiPointer(ui, 160, 90, true, late);
    expect([click.ui.screen, click.action]).toEqual(['playing', 'anyKey']);
  });

  it('the pause and the summary appear at once, as before', () => {
    expect(enterFromPlay(playing(), 'paused', T0)).toEqual(enterScreen(playing(), 'paused', T0));
    expect(enterFromPlay(playing(), 'summary', T0)).toEqual(enterScreen(playing(), 'summary', T0));
  });
});
