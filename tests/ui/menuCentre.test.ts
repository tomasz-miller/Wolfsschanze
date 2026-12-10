import { describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS } from '../../src/game/options';
import { GLYPH_H, textWidth } from '../../src/render/font';
import { SCREEN_H, SCREEN_W, createFramebuffer } from '../../src/render/framebuffer';
import { ACCENT, ITEM_DISABLED, drawScreen } from '../../src/render/screens';
import { ANY_KEY_GUARD_SEC, enterScreen, initialUi, layoutItems, uiPointer, type UiState } from '../../src/ui/menu';
import type { Screen } from '../../src/ui/screens';
import { TEXT } from '../../src/ui/text';

const T0 = 100;
const LATE = T0 + ANY_KEY_GUARD_SEC + 0.01;
const at = (screen: Screen, over: Partial<UiState> = {}): UiState => ({
  ...enterScreen(initialUi({ ...DEFAULT_OPTIONS }, true, T0), screen, T0),
  ...over,
});
const CASES: [string, UiState][] = [
  ['title with a save', at('title', { hasSave: true })],
  ['title without a save', at('title', { hasSave: false })],
  ['pause', at('paused')],
];

describe('title and pause menus are centred on the screen (18d fix 1)', () => {
  for (const [name, ui] of CASES) {
    it(`${name}: every label is centred on its own on the centre column`, () => {
      for (const item of layoutItems(ui)) {
        const centre = item.x + textWidth(item.label) / 2;
        expect(Math.abs(centre - SCREEN_W / 2), item.id).toBeLessThanOrEqual(1);
      }
    });

    it(`${name}: hovering or clicking the label's middle selects or activates that item`, () => {
      layoutItems(ui).forEach((item, n) => {
        const x = item.x + (textWidth(item.label) >> 1);
        const y = item.y + (GLYPH_H >> 1);
        const hover = uiPointer({ ...ui, sel: n === 0 ? 1 : 0 }, x, y, false, LATE);
        if (!item.enabled) {
          expect(hover.ui.sel, item.id).not.toBe(n);
          return;
        }
        expect(hover.ui.sel, item.id).toBe(n);
        const click = uiPointer(ui, x, y, true, LATE);
        expect(click.ui === ui && click.action === null, item.id).toBe(false);
      });
    });
  }

  for (const hasSave of [true, false]) {
    it(`title ${hasSave ? 'with' : 'without'} a save: "Coming soon" is centred on its own line right under Preview (fix 2)`, () => {
      const ui = at('title', { hasSave });
      const items = layoutItems(ui);
      const preview = items.find((i) => i.id === 'preview')!;
      expect(preview.note).toBe(TEXT.comingSoon);
      expect(Math.abs(preview.x + textWidth(preview.label) / 2 - SCREEN_W / 2)).toBeLessThanOrEqual(1);
      const at_ = preview.noteAt!;
      expect(at_).toBeDefined();
      expect(Math.abs(at_.x + textWidth(TEXT.comingSoon) / 2 - SCREEN_W / 2)).toBeLessThanOrEqual(1);
      // Its own line directly under the label: below Preview's hit box, at most one line gap further.
      expect(at_.y).toBeGreaterThanOrEqual(preview.box.y + preview.box.h);
      expect(at_.y - preview.y).toBeLessThanOrEqual(2 * GLYPH_H);
      // Inside the screen, clear of every item's box.
      expect(at_.x).toBeGreaterThanOrEqual(0);
      expect(at_.y + GLYPH_H + 1).toBeLessThanOrEqual(SCREEN_H);
      for (const it of items) {
        const b = it.box;
        const overlaps = at_.x < b.x + b.w && at_.x + textWidth(TEXT.comingSoon) > b.x && at_.y < b.y + b.h && at_.y + GLYPH_H + 1 > b.y;
        expect(overlaps, it.id).toBe(false);
      }
      // Not selectable: the mouse on the note changes nothing.
      const mx = at_.x + (textWidth(TEXT.comingSoon) >> 1);
      const my = at_.y + (GLYPH_H >> 1);
      expect(uiPointer(ui, mx, my, false, LATE)).toEqual({ ui, action: null });
      expect(uiPointer(ui, mx, my, true, LATE)).toEqual({ ui, action: null });
      // Drawn there in the dim note colour, and nothing dim on Preview's own row right of the label.
      const fb = createFramebuffer(SCREEN_W, SCREEN_H);
      drawScreen(fb, ui);
      let onLine = 0;
      for (let y = at_.y; y < at_.y + GLYPH_H + 1; y++) for (let x = 0; x < SCREEN_W; x++) if (fb.out[y * SCREEN_W + x] === ITEM_DISABLED) onLine++;
      expect(onLine).toBeGreaterThan(0);
      for (let y = preview.y; y < preview.y + GLYPH_H; y++) {
        for (let x = preview.x + textWidth(preview.label) + 1; x < SCREEN_W; x++) {
          expect(fb.out[y * SCREEN_W + x], `${x},${y}`).not.toBe(ITEM_DISABLED);
        }
      }
    });
  }

  it('the selection dash sits just left of the selected (centred) label', () => {
    for (const [, ui] of CASES) {
      const items = layoutItems(ui);
      for (let n = 0; n < items.length; n++) {
        if (!items[n]!.enabled) continue;
        const fb = createFramebuffer(SCREEN_W, SCREEN_H);
        drawScreen(fb, { ...ui, sel: n });
        const it = items[n]!;
        let dash = -1;
        for (let x = 0; x < SCREEN_W; x++) if (fb.out[(it.y + 3) * SCREEN_W + x] === ACCENT) dash = x;
        expect(dash, it.id).toBeGreaterThan(it.x - 10);
        expect(dash, it.id).toBeLessThan(it.x);
      }
    }
  });
});
