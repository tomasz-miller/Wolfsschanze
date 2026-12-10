import { buildDecor, decorFrames } from '../art/decor';
import { buildFpWeapons } from '../art/fpWeapons';
import { buildEnemyArt } from '../art/enemies';
import type { EnemyArt } from '../art/enemies';
import { buildItems } from '../art/items';
import { PALETTE } from '../art/palette';
import type { Sprite, SpriteSet } from '../art/paperdoll';
import type { DecorSprite, PickupKind } from '../level/types';
import { NOIR } from '../render/lighting';
import { PICKUP_MIN_LIGHT } from '../render/sprites';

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

const KINDS: readonly { key: keyof EnemyArt; name: string; shoot: readonly [string, string] }[] = [
  { key: 'guard', name: 'Guard (pistol)', shoot: ['aim', 'fire'] },
  { key: 'soldier', name: 'Soldier (machine gun)', shoot: ['aim', 'fire'] },
  { key: 'dog', name: 'Dog', shoot: ['snarl', 'bite'] },
  { key: 'boss', name: 'Ratzenhuber', shoot: ['aim', 'fire'] },
];
const ITEM_KINDS: readonly PickupKind[] = ['medkit', 'ration', 'ammo', 'brassKey', 'ironKey', 'lmg', 'hmg'];
const DECOR_KINDS: readonly DecorSprite[] = ['table', 'barrel', 'locker', 'bunk'];
const DEATH_NAMES = ['stagger', 'down', 'falling', 'lying'];

/** Every frame of a set, labelled, in the order the renderer uses them. */
function setFrames(set: SpriteSet, shoot: readonly [string, string]): { label: string; sprite: Sprite; mirror?: boolean }[] {
  const frames: { label: string; sprite: Sprite; mirror?: boolean }[] = [];
  for (const view of ['front', 'side', 'back'] as const) {
    set.views[view].forEach((sprite, i) => frames.push({ label: `${view} ${i === 0 ? 'stand' : `walk ${i}`}`, sprite }));
  }
  frames.push({ label: 'side stand (mirrored)', sprite: set.views.side[0]!, mirror: true });
  frames.push({ label: `shoot: ${shoot[0]}`, sprite: set.shoot[0]! }, { label: `shoot: ${shoot[1]}`, sprite: set.shoot[1]! });
  frames.push({ label: 'pain', sprite: set.pain });
  set.death.forEach((sprite, i) => frames.push({ label: `death ${i}: ${DEATH_NAMES[i] ?? ''}`, sprite }));
  return frames;
}

function heading(text: string): HTMLElement {
  const title = document.createElement('h2');
  title.textContent = text;
  title.style.cssText = 'font:14px monospace;margin:10px 12px;';
  return title;
}

/**
 * Dev page (`?dev=sprites`): for each enemy kind every frame at x4 on two backgrounds and the standing and fire frames
 * at several light levels, then the pickups and the decor (every view; the side also mirrored) at three light levels
 * on both backgrounds, then the first-person weapons.
 */
export function showSpriteSheet(): void {
  document.body.replaceChildren();
  document.body.style.cssText = 'margin:0;background:#202020;color:#ddd;font:13px monospace;overflow:auto;';
  const art = buildEnemyArt();
  const root = document.createElement('main');

  for (const kind of KINDS) {
    const set = art[kind.key];
    const stand = set.views.front[0]!;
    const frames = setFrames(set, kind.shoot);
    root.append(heading(`${kind.name} sprites, ${stand.w}x${stand.h}, x${ZOOM}`));
    for (const bg of BACKGROUNDS) {
      root.append(row(bg.name, bg.css, frames.map((f) => figure(f.sprite, f.label, 1, f.mirror ?? false))));
    }
    const lit: { name: string; sprite: Sprite }[] = [
      { name: 'front', sprite: stand },
      { name: 'side', sprite: set.views.side[0]! },
      { name: kind.shoot[1], sprite: set.shoot[1]! },
    ];
    for (const bg of [BACKGROUNDS[1]!, BACKGROUNDS[0]!]) {
      root.append(
        row(
          `${kind.name} at several light levels (${bg.name})`,
          bg.css,
          lit.flatMap((f) => LIGHT_LEVELS.map((l) => figure(f.sprite, `${f.name}, ${l.label}`, l.light))),
        ),
      );
    }
  }

  const items = buildItems();
  const itemLights: readonly { label: string; light: number }[] = [
    { label: 'light 1.0', light: 1 },
    { label: 'light 0.5', light: 0.5 },
    { label: `pickup floor ${PICKUP_MIN_LIGHT}`, light: PICKUP_MIN_LIGHT },
  ];
  root.append(heading(`Pickups, x${ZOOM} (same pixel size as the enemies)`));
  for (const bg of BACKGROUNDS) {
    for (const l of itemLights) {
      root.append(
        row(
          `${bg.name}, ${l.label}`,
          bg.css,
          ITEM_KINDS.map((k) => figure(items[k], `${k} ${items[k].w}x${items[k].h}`, l.light)),
        ),
      );
    }
  }

  const decor = buildDecor();
  const decorLights = [LIGHT_LEVELS[0]!, LIGHT_LEVELS[1]!, LIGHT_LEVELS[2]!];
  root.append(heading(`Decor, x${ZOOM} (same pixel size as the enemies)`));
  for (const bg of BACKGROUNDS) {
    for (const l of decorLights) {
      root.append(
        row(
          `${bg.name}, ${l.label}`,
          bg.css,
          DECOR_KINDS.flatMap((k) => {
            const frames = decorFrames(decor, k).map((f) =>
              figure(f.sprite, `${k}${f.view === 'single' ? '' : ` ${f.view}`} ${f.sprite.w}x${f.sprite.h}`, l.light),
            );
            // The side view as the renderer draws it from the other side.
            if (k !== 'barrel') frames.splice(2, 0, figure(decor[k].side, `${k} side (mirrored)`, l.light, true));
            return frames;
          }),
        ),
      );
    }
  }

  const fp = buildFpWeapons();
  const fpFrames = (): HTMLElement[] =>
    (['knife', 'pistol', 'lmg', 'hmg'] as const).flatMap((id) => {
      const { idle, fire, recover } = fp[id];
      const frames = [figure(idle, `${id} idle`), figure(fire, `${id} ${id === 'knife' ? 'stab' : 'fire'}`)];
      if (recover) frames.push(figure(recover, `${id} recover`));
      return frames;
    });
  const size = `${fp.pistol.idle.w}x${fp.pistol.idle.h}`;
  root.append(heading(`First-person weapons, ${size}, x${ZOOM}`));
  for (const bg of BACKGROUNDS) root.append(row(bg.name, bg.css, fpFrames()));
  document.body.append(root);
}
