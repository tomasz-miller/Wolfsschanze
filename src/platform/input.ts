import type { Command, WeaponId } from '../sim/types';

export interface InputState {
  /** KeyboardEvent.code values currently held. */
  held: Set<string>;
  /** Accumulated pointer-lock movementX since the last consume. */
  mouseDx: number;
  /** Left button held (pointer-locked press until mouseup). */
  fire: boolean;
  /** Edge-triggered: set by every pointer-locked left mousedown, cleared on consume. */
  firePressed?: boolean;
  /** Edge-triggered: set by a non-repeat Space keydown, cleared on consume. */
  usePressed: boolean;
  select?: WeaponId;
  /** Wheel deltaY in pixels since the last step (down positive); a command takes one step per WHEEL_STEP_PX. */
  wheel: number;
}

export interface Input {
  state: InputState;
  consumeCommand(sensitivity: number): Command;
  onBlur(): void;
  dispose(): void;
}

const TURN_PER_PIXEL = 0.0025;

/** Wheel travel for one weapon step; a common mouse notch (100 px, or 3 lines = 120 px) is at least one step. */
export const WHEEL_STEP_PX = 40;
/** WheelEvent.deltaMode values (MDN): 0 DOM_DELTA_PIXEL, 1 DOM_DELTA_LINE, 2 DOM_DELTA_PAGE. */
const DOM_DELTA_LINE = 1;
const DOM_DELTA_PAGE = 2;
/** Pixels per line and per page when the browser reports wheel deltas in lines or pages. */
const WHEEL_LINE_PX = 40;
const WHEEL_PAGE_PX = 800;

/** Wheel deltaY in pixels. deltaMode is read first: some browsers change the unit of deltaY once deltaMode is read. */
function wheelPixels(e: WheelEvent): number {
  const mode = e.deltaMode;
  const dy = e.deltaY;
  if (mode === DOM_DELTA_LINE) return dy * WHEEL_LINE_PX;
  if (mode === DOM_DELTA_PAGE) return dy * WHEEL_PAGE_PX;
  return dy;
}

const WEAPON_KEYS: Record<string, WeaponId> = {
  Digit1: 'knife',
  Digit2: 'pistol',
  Digit3: 'lmg',
  Digit4: 'hmg',
};

const HANDLED_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', ...Object.keys(WEAPON_KEYS)]);

export function commandFromInput(s: InputState, sensitivity: number): Command {
  const axis = (pos: string, neg: string): -1 | 0 | 1 =>
    ((s.held.has(pos) ? 1 : 0) - (s.held.has(neg) ? 1 : 0)) as -1 | 0 | 1;
  const cmd: Command = {
    forward: axis('KeyW', 'KeyS'),
    strafe: axis('KeyD', 'KeyA'),
    turn: s.mouseDx * sensitivity * TURN_PER_PIXEL,
    fire: s.fire,
    use: s.usePressed,
  };
  if (s.firePressed) cmd.firePressed = true;
  if (s.select) cmd.select = s.select;
  if (Math.abs(s.wheel) >= WHEEL_STEP_PX) cmd.cycle = s.wheel > 0 ? 1 : -1;
  return cmd;
}

export function createInput(
  target: HTMLElement,
  win: Window = window,
  doc: Document = document,
): Input {
  const state: InputState = {
    held: new Set(),
    mouseDx: 0,
    fire: false,
    firePressed: false,
    usePressed: false,
    wheel: 0,
  };
  const locked = (): boolean => doc.pointerLockElement === target;

  const onKeyDown = (e: Event): void => {
    const k = e as KeyboardEvent;
    if (!HANDLED_KEYS.has(k.code)) return;
    if (locked()) k.preventDefault();
    else if (k.code === 'Space') k.preventDefault(); // no page scroll
    if (k.code === 'Space') {
      if (!k.repeat) state.usePressed = true;
      return;
    }
    const weapon = WEAPON_KEYS[k.code];
    if (weapon) {
      if (!k.repeat) state.select = weapon;
      return;
    }
    state.held.add(k.code);
  };
  const onKeyUp = (e: Event): void => {
    state.held.delete((e as KeyboardEvent).code);
  };
  const onMouseMove = (e: Event): void => {
    if (locked()) state.mouseDx += (e as MouseEvent).movementX;
  };
  const onMouseDown = (e: Event): void => {
    if ((e as MouseEvent).button === 0 && locked()) {
      state.fire = true;
      state.firePressed = true;
    }
  };
  const onMouseUp = (e: Event): void => {
    if ((e as MouseEvent).button === 0) state.fire = false;
  };
  const onWheel = (e: Event): void => {
    if (locked()) state.wheel += wheelPixels(e as WheelEvent);
  };
  const onBlur = (): void => {
    state.held.clear();
    state.mouseDx = 0;
    state.fire = false;
    state.firePressed = false;
    state.usePressed = false;
    state.select = undefined;
    state.wheel = 0;
  };

  win.addEventListener('keydown', onKeyDown);
  win.addEventListener('keyup', onKeyUp);
  win.addEventListener('mousemove', onMouseMove);
  win.addEventListener('mouseup', onMouseUp);
  win.addEventListener('blur', onBlur);
  target.addEventListener('mousedown', onMouseDown);
  target.addEventListener('wheel', onWheel);

  return {
    state,
    consumeCommand(sensitivity) {
      const cmd = commandFromInput(state, sensitivity);
      state.mouseDx = 0;
      state.firePressed = false;
      state.usePressed = false;
      state.select = undefined;
      // At most one step per command: whole steps beyond it are dropped, the part below a step is kept.
      state.wheel %= WHEEL_STEP_PX;
      return cmd;
    },
    onBlur,
    dispose() {
      win.removeEventListener('keydown', onKeyDown);
      win.removeEventListener('keyup', onKeyUp);
      win.removeEventListener('mousemove', onMouseMove);
      win.removeEventListener('mouseup', onMouseUp);
      win.removeEventListener('blur', onBlur);
      target.removeEventListener('mousedown', onMouseDown);
      target.removeEventListener('wheel', onWheel);
    },
  };
}
