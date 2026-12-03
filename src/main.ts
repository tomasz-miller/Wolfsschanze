import { createGameLoop } from './platform/loop';
import { createInput } from './platform/input';
import { computeViewport } from './platform/viewport';
import { CanvasRenderer } from './render/canvasRenderer';
import { FlashTracker } from './render/lighting';
import { TEST_LEVEL } from './level/levels';
import { parseLevel } from './level/parse';
import { DEFAULT_LOADOUT, createWorld, step, takeEvents } from './sim/world';

const canvas = document.getElementById('game') as HTMLCanvasElement | null;
const overlay = document.getElementById('overlay');
if (!canvas || !overlay) throw new Error('#game canvas or #overlay not found');

const SENSITIVITY = 1;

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

const world = createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT);
const input = createInput(canvas);
const renderer = new CanvasRenderer(canvas);
const flashes = new FlashTracker();

let paused = true;
function setPaused(p: boolean): void {
  paused = p;
  overlay!.textContent = p ? 'Click to play' : '';
}
setPaused(true);

canvas.addEventListener('click', () => {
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
    if (world.status !== 'playing') return;
    step(world, cmd);
    flashes.trackFlashes(takeEvents(world), world.tick);
  },
  render: (_alpha, t) => renderer.render(world, t, flashes.activeDynLights(world.tick)),
  isPaused: () => paused,
});
loop.start();
