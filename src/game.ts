import { createGameLoop } from './platform/loop';
import { createInput } from './platform/input';
import { computeViewport } from './platform/viewport';
import { CanvasRenderer } from './render/canvasRenderer';
import { HitConfirm } from './render/crosshair';
import type { Framebuffer } from './render/framebuffer';
import { SCREEN_H, SCREEN_W } from './render/framebuffer';
import { WinceTracker } from './render/hud';
import { FlashTracker } from './render/lighting';
import { MessageTracker } from './render/messages';
import { drawFrameTime, drawScreen, type ScreenInfo } from './render/screens';
import { createFootsteps, createWebAudioSink, routeEvents } from './audio/audioSystem';
import { TEST_LEVEL } from './level/levels';
import { devLevelsFromSearch } from './dev/level';
import { loadoutFromSearch } from './dev/loadout';
import { devFlags, giveAll, smoothFrameMs, toggleGod } from './game/dev';
import { loadOptions, saveOptions, type Options } from './game/options';
import { loadSave, type SaveData } from './game/save';
import { createSession, type Session } from './game/session';
import { browserStore, memoryStore } from './platform/storage';
import { DEFAULT_LOADOUT, step, takeEvents } from './sim/world';
import { enterScreen, initialUi, uiKey, uiPointer, type UiResult, type UiState } from './ui/menu';
import { nextScreen, type Screen } from './ui/screens';
import { summaryRows } from './ui/summary';
import { TEXT } from './ui/text';

const canvas = document.getElementById('game') as HTMLCanvasElement | null;
if (!canvas) throw new Error('#game canvas not found');

/** `?level=boss` plays the boss arena alone (Task 16); it can be combined with `?give=all`. */
const DEV_LEVELS = devLevelsFromSearch(window.location.search);
/** Levels in play order. M1 plays TEST_LEVEL alone until level 1 joins CAMPAIGN (a later task). */
const LEVELS = DEV_LEVELS ?? [TEST_LEVEL];
/** `?give=all` starts (and restarts) with every weapon and full ammo. */
const requested = loadoutFromSearch(window.location.search);
const DEV_LOADOUT = requested === DEFAULT_LOADOUT ? undefined : requested;
/** `?dev` (any value but `sprites`, which main.ts sends to the sprite sheet). */
const DEV = devFlags(window.location.search).enabled;

document.body.style.cssText = 'margin:0;background:#000;overflow:hidden;';
canvas.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);image-rendering:pixelated;';

function resize(): void {
  const v = computeViewport(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
  canvas!.style.width = `${v.cssW}px`;
  canvas!.style.height = `${v.cssH}px`;
}
window.addEventListener('resize', resize);
resize();

// Options live in the real store, always. A `?give=all`, `?level=boss` or `?dev` session saves to (and Continue reads
// from) a store that lives as long as the page, so neither a dev loadout nor a dev level reaches the player's autosave,
// and a dev level never starts from it.
const store = browserStore();
const sessionStore = DEV_LOADOUT !== undefined || DEV_LEVELS !== undefined || DEV ? memoryStore() : store;
const hasSave = (): boolean => loadSave(sessionStore, LEVELS.length) !== null;

const input = createInput(canvas);
const renderer = new CanvasRenderer(canvas);
const sink = createWebAudioSink();
const footsteps = createFootsteps();
let flashes = new FlashTracker();
let hits = new HitConfirm();
let messages = new MessageTracker();
let wince = new WinceTracker();
/** Render time of the last frame: the clock messages and the wince run on (the sim step has none of its own). */
let renderTime = 0;
/** The play-through; created by New Game or Continue, dropped by Quit to title. */
let session: Session | null = null;
/** Set when a screen over a frozen frame opens: the next frame renders the world once more under it. */
let freezeNext = false;
/** Dev (F3): show the frame time, smoothed over the rendered frames. */
let showFrameTime = false;
let frameMs = 0;
let lastFrameSec = 0;

/** Seconds on the clock the render time uses, for input event times. */
const now = (): number => performance.now() / 1000;
let ui: UiState = initialUi(loadOptions(store), hasSave(), now());

function applyOptions(o: Options): void {
  renderer.gamma = o.gamma;
  sink.setVolume(o.volume);
}
applyOptions(ui.options);

const locked = (): boolean => document.pointerLockElement === canvas;

/**
 * Asks for the pointer lock. It can throw or reject (no user activation, Esc is not one, or Chrome's ~1 s refusal after
 * the user left the lock); playing then stays unlocked, shows "Click to play", and a click asks again.
 */
function requestLock(): void {
  if (locked()) return;
  try {
    const r = canvas!.requestPointerLock() as unknown;
    if (r instanceof Promise) r.catch(() => undefined);
  } catch {
    // Refused: see above.
  }
}

/** Fresh per-level render and audio state, on every level change (restart, next level, new game, continue, quit). */
function resetLevelState(): void {
  flashes = new FlashTracker();
  hits = new HitConfirm();
  messages = new MessageTracker();
  wince = new WinceTracker();
  sink.loop('siren', false);
  footsteps.reset();
}

function startSession(from: SaveData | null): void {
  session = createSession(LEVELS, sessionStore, from, 1, { devLoadout: DEV_LOADOUT });
  resetLevelState();
}

/** Screens drawn over the frozen last frame of play. */
const FROZEN: readonly Screen[] = ['paused', 'dead', 'summary'];
/** Death and the summary keep the pointer lock, so a click goes on without asking for it again. */
const KEEPS_LOCK: readonly Screen[] = ['dead', 'summary'];

/** After a screen change: the title rereads the save; the sim starting or stopping drops held input; lock follows. */
function entered(prev: Screen): void {
  const s = ui.screen;
  if (s === 'title') ui = { ...ui, hasSave: hasSave() };
  if (prev === 'playing' || s === 'playing') input.onBlur();
  if (prev === 'playing' && FROZEN.includes(s)) freezeNext = true;
  if (s === 'playing') requestLock();
  else if (!KEEPS_LOCK.includes(s) && locked()) document.exitPointerLock();
}

/** Applies an input's result: the action's side effects, then the new screen. */
function apply(r: UiResult): void {
  const prev = ui.screen;
  ui = r.ui;
  switch (r.action) {
    case 'newGame':
      startSession(null);
      break;
    case 'continue':
      startSession(loadSave(sessionStore, LEVELS.length));
      break;
    case 'quit':
      session = null;
      resetLevelState();
      break;
    case 'anyKey':
      if (prev === 'dead') session?.restartLevel();
      else if (prev === 'summary') session?.nextLevel();
      if (prev !== 'intro') resetLevelState();
      break;
    case 'options':
      applyOptions(ui.options);
      saveOptions(store, ui.options);
      break;
    case 'lock':
      requestLock();
      break;
    default:
      break;
  }
  if (ui.screen !== prev) entered(prev);
}

/** The screen `ev` leads to from playing, at once (lock lost, blur, death, the elevator). */
function leavePlaying(ev: 'esc' | 'died' | 'levelComplete'): void {
  if (ui.screen !== 'playing') return;
  apply({ ui: enterScreen(ui, nextScreen('playing', ev), now()), action: null });
}

/** Mouse position in framebuffer pixels. */
function fbPoint(e: MouseEvent): [number, number] {
  const r = canvas!.getBoundingClientRect();
  return [Math.floor(((e.clientX - r.left) * SCREEN_W) / r.width), Math.floor(((e.clientY - r.top) * SCREEN_H) / r.height)];
}

/**
 * Dev cheats, only with `?dev`: F1 every weapon and full ammo, F2 god mode on/off (both confirmed by a message, both
 * need a session), F3 the frame-time readout. Returns true for F1-F3, which then reach neither the screens nor the
 * browser.
 */
function devKey(e: KeyboardEvent): boolean {
  if (e.code !== 'F1' && e.code !== 'F2' && e.code !== 'F3') return false;
  e.preventDefault();
  if (e.repeat) return true;
  const player = session?.world.player;
  if (e.code === 'F3') showFrameTime = !showFrameTime;
  else if (player && e.code === 'F1') {
    giveAll(player);
    messages.show(TEXT.devAllWeapons, renderTime);
  } else if (player) messages.show(toggleGod(player) ? TEXT.devGodOn : TEXT.devGodOff, renderTime);
  return true;
}

// These listeners sit on window and are added after createInput, so the game input sees each event first and a
// screen change to or from playing (input.onBlur) clears whatever it took from the key or click that caused it.
window.addEventListener('keydown', (e) => {
  sink.unlock();
  if (DEV && devKey(e)) return;
  if (ui.screen === 'playing' && locked()) return;
  apply(uiKey(ui, e.code, e.repeat, now()));
});
window.addEventListener('mousemove', (e) => {
  if (!locked()) apply(uiPointer(ui, ...fbPoint(e), false, now()));
});
window.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  sink.unlock();
  if (ui.screen === 'playing' && locked()) return;
  apply(uiPointer(ui, ...fbPoint(e), true, now()));
});
document.addEventListener('pointerlockchange', () => {
  if (!locked()) leavePlaying('esc');
  else if (ui.screen === 'playing') input.onBlur(); // the sim starts now: nothing pressed while unlocked carries over
  else if (!KEEPS_LOCK.includes(ui.screen)) document.exitPointerLock(); // a late grant
});
window.addEventListener('blur', () => leavePlaying('esc'));

/** Screen extras: the summary's level name and rows. */
function screenInfo(): ScreenInfo {
  if (ui.screen !== 'summary' || !session) return {};
  const world = session.world;
  return { summary: { name: world.level.source.name, rows: summaryRows(world.stats, session.levelTimeSec) } };
}
const drawDev = (fb: Framebuffer): void => {
  if (showFrameTime) drawFrameTime(fb, frameMs);
};
const drawUi = (fb: Framebuffer): void => {
  drawScreen(fb, ui, screenInfo());
  drawDev(fb);
};

const loop = createGameLoop({
  readCommand: () => input.consumeCommand(ui.options.sensitivity),
  step: (cmd) => {
    if (!session) return;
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
    if (world.status !== 'playing') leavePlaying(world.status === 'dead' ? 'died' : 'levelComplete');
  },
  render: (_alpha, t) => {
    renderTime = t;
    if (lastFrameSec > 0) frameMs = smoothFrameMs(frameMs, (t - lastFrameSec) * 1000);
    lastFrameSec = t;
    const s = ui.screen;
    const world = session?.world;
    const overFrame = FROZEN.includes(s) || (s === 'options' && ui.optionsFrom === 'paused');
    if (world && (s === 'playing' || (freezeNext && overFrame))) {
      // Live play; without the lock the same frame with its click-to-play line. Right after play stops, one last world
      // frame (the death, the elevator) becomes the frozen frame under the screen.
      const overlay = s === 'playing' && locked() ? drawDev : drawUi;
      renderer.render(world, t, flashes.activeDynLights(world.tick), hits.sample(t), messages, wince.active(t), overlay);
      freezeNext = false;
    } else renderer.present(drawUi, overFrame);
  },
  isPaused: () => !(session && ui.screen === 'playing' && locked()),
});
loop.start();
