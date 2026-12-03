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
  wheel: number;
}

export interface Input {
  state: InputState;
  consumeCommand(sensitivity: number): Command;
  onBlur(): void;
  dispose(): void;
}

const TURN_PER_PIXEL = 0.0025;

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
    if (locked()) state.wheel += Math.sign((e as WheelEvent).deltaY);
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
      state.wheel = 0;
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
