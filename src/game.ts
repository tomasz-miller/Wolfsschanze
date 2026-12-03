import { createGameLoop } from './platform/loop';
import { createInput } from './platform/input';
import { computeViewport } from './platform/viewport';
import { CanvasRenderer } from './render/canvasRenderer';
import { HitConfirm } from './render/crosshair';
import { FlashTracker } from './render/lighting';
import { createFootsteps, createWebAudioSink, routeEvents } from './audio/audioSystem';
import { TEST_LEVEL } from './level/levels';
import { parseLevel } from './level/parse';
import { loadoutFromSearch } from './dev/loadout';
import { createWorld, step, takeEvents } from './sim/world';

const canvas = document.getElementById('game') as HTMLCanvasElement | null;
const overlay = document.getElementById('overlay');
if (!canvas || !overlay) throw new Error('#game canvas or #overlay not found');

const SENSITIVITY = 1;
/** `?give=all` starts (and restarts) with every weapon and full ammo. */
const LOADOUT = loadoutFromSearch(window.location.search);

document.body.style.cssText = 'margin:0;background:#000;overflow:hidden;';
canvas.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);image-rendering:pixelated;';
overlay.style.cssText =
  'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#ddd;font:20px monospace;pointer-events:none;';

function resize(): void {
  const v = computeViewport(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
  canvas!.style.width = `${v.cssW}px`;
  canvas!.style.height = `${v.cssH}px`;
}
window.addEventListener('resize', resize);
resize();

// Parsed once: the renderer caches the light bake per level object, so a restart reuses it.
const level = parseLevel(TEST_LEVEL);
let world = createWorld(level, 1, LOADOUT);
const input = createInput(canvas);
const renderer = new CanvasRenderer(canvas);
let flashes = new FlashTracker();
let hits = new HitConfirm();
const sink = createWebAudioSink();
const footsteps = createFootsteps();

// Temporary until the level summary screen (Task 18) and the death screen (Task 14): the elevator or the player's
// death ends the level here, and a click restarts it.
let ended: 'complete' | 'dead' | null = null;
const ENDED_TEXT = { complete: 'Level complete. Click to restart', dead: 'You died. Click to restart' } as const;
let paused = true;
function setPaused(p: boolean): void {
  paused = p;
  overlay!.textContent = !p ? '' : ended ? ENDED_TEXT[ended] : 'Click to play';
}
setPaused(true);

function restartLevel(): void {
  world = createWorld(level, 1, LOADOUT);
  flashes = new FlashTracker();
  hits = new HitConfirm();
  sink.loop('siren', false);
  footsteps.reset();
  ended = null;
}

canvas.addEventListener('click', () => {
  sink.unlock();
  if (ended) restartLevel();
  try {
    const r = canvas.requestPointerLock() as unknown;
    if (r instanceof Promise) r.catch(() => undefined);
  } catch {
    // Pointer Lock unavailable: still let the player try keyboard play.
  }
  setPaused(false);
});

document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== canvas) {
    input.onBlur();
    setPaused(true);
  }
});
window.addEventListener('blur', () => {
  input.onBlur();
  setPaused(true);
});

const loop = createGameLoop({
  readCommand: () => input.consumeCommand(SENSITIVITY),
  step: (cmd) => {
    if (world.status === 'playing') {
      step(world, cmd);
      const events = takeEvents(world);
      flashes.trackFlashes(events, world.tick);
      hits.track(events);
      routeEvents(events, world, sink);
      footsteps.update(world, sink);
    }
    if (world.status !== 'playing' && !ended) {
      ended = world.status;
      input.onBlur();
      setPaused(true);
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    }
  },
  render: (_alpha, t) => renderer.render(world, t, flashes.activeDynLights(world.tick), hits.sample(t)),
  isPaused: () => paused,
});
loop.start();
