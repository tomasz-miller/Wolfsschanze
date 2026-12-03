import { buildFpWeapons } from '../art/fpWeapons';
import { buildGuard } from '../art/guard';
import { PALETTE } from '../art/palette';
import type { Sprite } from '../art/paperdoll';
import { NOIR } from '../render/lighting';

const ZOOM = 4;
const BACKGROUNDS: readonly { name: string; css: string }[] = [
  { name: 'Mid-grey background', css: '#808080' },
  { name: 'Near-black background', css: '#0a0a0c' },
];
const LIGHT_LEVELS: readonly { label: string; light: number }[] = [
  { label: 'light 1.0', light: 1 },
  { label: 'light 0.5', light: 0.5 },
  { label: 'light 0.25', light: 0.25 },
  { label: `minSprite ${NOIR.minSprite}`, light: NOIR.minSprite },
];

/** Draws a sprite at integer zoom into a new canvas, multiplied by a light level (clamped to minSprite). */
function spriteCanvas(sprite: Sprite, light: number, mirror = false): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = sprite.w * ZOOM;
  canvas.height = sprite.h * ZOOM;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas not supported');
  const l = Math.max(light, NOIR.minSprite);
  for (let y = 0; y < sprite.h; y++) {
    for (let x = 0; x < sprite.w; x++) {
      const idx = sprite.px[y * sprite.w + (mirror ? sprite.w - 1 - x : x)]!;
      if (idx === 0) continue;
      const c = PALETTE[idx]!;
      ctx.fillStyle = `rgb(${Math.round(c[0] * l)},${Math.round(c[1] * l)},${Math.round(c[2] * l)})`;
      ctx.fillRect(x * ZOOM, y * ZOOM, ZOOM, ZOOM);
    }
  }
  return canvas;
}

function figure(sprite: Sprite, label: string, light = 1, mirror = false): HTMLElement {
  const fig = document.createElement('figure');
  fig.style.cssText = 'margin:0;display:flex;flex-direction:column;align-items:center;gap:4px;';
  fig.append(spriteCanvas(sprite, light, mirror));
  const cap = document.createElement('figcaption');
  cap.textContent = label;
  cap.style.cssText = 'font:11px monospace;color:#c8c8c8;text-align:center;max-width:140px;';
  fig.append(cap);
  return fig;
}

function row(title: string, bg: string, figures: HTMLElement[]): HTMLElement {
  const section = document.createElement('section');
  section.style.cssText = `background:${bg};padding:10px 12px;margin:0 0 10px;`;
  const h = document.createElement('h3');
  h.textContent = title;
  h.style.cssText = 'font:12px monospace;color:#d8d8d8;margin:0 0 8px;text-shadow:0 0 3px #000;';
  const strip = document.createElement('div');
  strip.style.cssText = 'display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;';
  strip.append(...figures);
  section.append(h, strip);
  return section;
}

/**
 * Dev page (`?dev=sprites`): every guard frame at x4 on two backgrounds, the standing frame at several light levels,
 * and the first-person weapon placeholders.
 */
export function showSpriteSheet(): void {
  document.body.replaceChildren();
  document.body.style.cssText = 'margin:0;background:#202020;color:#ddd;font:13px monospace;overflow:auto;';
  const guard = buildGuard();

  const frames: { label: string; sprite: Sprite; mirror?: boolean }[] = [];
  for (const view of ['front', 'side', 'back'] as const) {
    guard.views[view].forEach((sprite, i) =>
      frames.push({ label: `${view} ${i === 0 ? 'stand' : `walk ${i}`}`, sprite }),
    );
  }
  frames.push({ label: 'side stand (mirrored)', sprite: guard.views.side[0]!, mirror: true });
  frames.push({ label: 'shoot: aim', sprite: guard.shoot[0]! }, { label: 'shoot: fire', sprite: guard.shoot[1]! });
  frames.push({ label: 'pain', sprite: guard.pain });
  const deathNames = ['stagger', 'kneel', 'falling', 'lying'];
  guard.death.forEach((sprite, i) => frames.push({ label: `death ${i}: ${deathNames[i] ?? ''}`, sprite }));

  const root = document.createElement('main');
  const title = document.createElement('h2');
  title.textContent = `Guard sprites, 32x48, x${ZOOM}`;
  title.style.cssText = 'font:14px monospace;margin:10px 12px;';
  root.append(title);

  for (const bg of BACKGROUNDS) {
    root.append(row(bg.name, bg.css, frames.map((f) => figure(f.sprite, f.label, 1, f.mirror ?? false))));
  }
  const stand = guard.views.front[0]!;
  const fire = guard.shoot[1]!;
  root.append(
    row(
      'Standing front frame lit at several light levels (near-black background)',
      BACKGROUNDS[1]!.css,
      LIGHT_LEVELS.map((l) => figure(stand, l.label, l.light)),
    ),
    row(
      'Same on mid-grey',
      BACKGROUNDS[0]!.css,
      LIGHT_LEVELS.map((l) => figure(stand, l.label, l.light)),
    ),
    row(
      'Fire frame (flash would be drawn fullbright later)',
      BACKGROUNDS[1]!.css,
      LIGHT_LEVELS.map((l) => figure(fire, l.label, l.light)),
    ),
  );

  const fp = buildFpWeapons();
  const fpFrames = (): HTMLElement[] =>
    (['knife', 'pistol', 'lmg', 'hmg'] as const).flatMap((id) => [
      figure(fp[id].idle, `${id} idle`),
      figure(fp[id].fire, `${id} ${id === 'knife' ? 'stab' : 'fire'}`),
    ]);
  for (const bg of BACKGROUNDS) root.append(row(`First-person weapons, 48x40 (${bg.name})`, bg.css, fpFrames()));
  document.body.append(root);
}
