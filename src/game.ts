import { createGameLoop } from './platform/loop';
import { createInput } from './platform/input';
import { computeViewport } from './platform/viewport';
import { CanvasRenderer } from './render/canvasRenderer';
import { HitConfirm } from './render/crosshair';
import { WinceTracker } from './render/hud';
import { FlashTracker } from './render/lighting';
import { MessageTracker } from './render/messages';
import { createFootsteps, createWebAudioSink, routeEvents } from './audio/audioSystem';
import { TEST_LEVEL } from './level/levels';
import { devLevelsFromSearch } from './dev/level';
import { loadoutFromSearch } from './dev/loadout';
import { loadSave } from './game/save';
import { createSession } from './game/session';
import { browserStore, memoryStore } from './platform/storage';
import { DEFAULT_LOADOUT, step, takeEvents } from './sim/world';

const canvas = document.getElementById('game') as HTMLCanvasElement | null;
const overlay = document.getElementById('overlay');
if (!canvas || !overlay) throw new Error('#game canvas or #overlay not found');

const SENSITIVITY = 1;
/** `?level=boss` plays the boss arena alone (Task 16); it can be combined with `?give=all`. */
const DEV_LEVELS = devLevelsFromSearch(window.location.search);
/** Levels in play order. M1 plays TEST_LEVEL alone until level 1 joins CAMPAIGN (a later task). */
const LEVELS = DEV_LEVELS ?? [TEST_LEVEL];
/** `?give=all` starts (and restarts) with every weapon and full ammo. */
const requested = loadoutFromSearch(window.location.search);
const DEV_LOADOUT = requested === DEFAULT_LOADOUT ? undefined : requested;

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

// Boots from the autosave if it is valid (the menu with Continue / New game comes in a later task). The session parses
// each level once, so the renderer's light bake, cached per level object, survives restarts. A `?give=all` or
// `?level=boss` session saves to memory only, so neither the dev loadout nor the dev level reaches the player's
// autosave; a dev level also ignores the autosave and starts fresh.
const store = browserStore();
const dev = DEV_LOADOUT !== undefined || DEV_LEVELS !== undefined;
const session = createSession(
  LEVELS,
  dev ? memoryStore() : store,
  DEV_LEVELS ? null : loadSave(store, LEVELS.length),
  1,
  { devLoadout: DEV_LOADOUT },
);
const input = createInput(canvas);
const renderer = new CanvasRenderer(canvas);
let flashes = new FlashTracker();
let hits = new HitConfirm();
let messages = new MessageTracker();
let wince = new WinceTracker();
/** Render time of the last frame: the clock messages and the wince run on (the sim step has none of its own). */
let renderTime = 0;
const sink = createWebAudioSink();
const footsteps = createFootsteps();

// Temporary until the level summary screen (Task 18): the elevator ends the level and a click goes on to the next one
// (M1 has one level, so it starts again with the start-of-game loadout). After death a click restarts the level with
// the loadout it was entered with.
let ended: 'complete' | 'dead' | null = null;
const ENDED_TEXT = { complete: 'Level complete. Click to continue', dead: 'You died. Click to restart' } as const;
let paused = true;
function setPaused(p: boolean): void {
  paused = p;
  overlay!.textContent = !p ? '' : ended ? ENDED_TEXT[ended] : 'Click to play';
}
setPaused(true);

/** Leaves the ended level: a new world for the session, and fresh per-level render and audio state. */
function leaveLevel(how: 'complete' | 'dead'): void {
  if (how === 'complete') session.nextLevel();
  else session.restartLevel();
  flashes = new FlashTracker();
  hits = new HitConfirm();
  messages = new MessageTracker();
  wince = new WinceTracker();
  sink.loop('siren', false);
  footsteps.reset();
  ended = null;
}

canvas.addEventListener('click', () => {
  sink.unlock();
  if (ended) leaveLevel(ended);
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
    const world = session.world;
    if (world.status === 'playing') {
      step(world, cmd);
      const events = takeEvents(world);
      flashes.trackFlashes(events, world.tick);
      hits.track(events);
      messages.track(events, renderTime);
      wince.track(events, renderTime);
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
  render: (_alpha, t) => {
    const world = session.world;
    renderTime = t;
    renderer.render(world, t, flashes.activeDynLights(world.tick), hits.sample(t), messages, wince.active(t));
  },
  isPaused: () => paused,
});
loop.start();
