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
  /** Pending wheel step for the next command: 1 next weapon (deltaY > 0), -1 previous, 0 none. */
  wheel: -1 | 0 | 1;
}

export interface Input {
  state: InputState;
  consumeCommand(sensitivity: number): Command;
  onBlur(): void;
  dispose(): void;
}

const TURN_PER_PIXEL = 0.0025;

/** Wheel events within this many ms (Event.timeStamp) of the one that last stepped are ignored, so a flick is one step. */
export const WHEEL_COOLDOWN_MS = 150;

const WEAPON_KEYS: Record<string, WeaponId> = {
  Digit1: 'knife',
  Digit2: 'pistol',
  Digit3: 'lmg',
  Digit4: 'hmg',
};

const HANDLED_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'Space', ...Object.keys(WEAPON_KEYS)]);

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
  if (s.held.has('ShiftLeft')) cmd.sneak = true;
  if (s.select) cmd.select = s.select;
  if (s.wheel !== 0) cmd.cycle = s.wheel;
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
  /** timeStamp of the wheel event that last stepped; null after blur. */
  let lastWheelStep: number | null = null;

  /**
   * Re-derives Shift from the event's modifier state. onBlur clears `held`, and a modifier held through that never
   * repeats its keydown (macOS), so a Shift still down would stop the sneak. With `shiftKey` true and neither Shift in
   * `held`, ShiftLeft is added (so right Shift also sneaks after a clear); with `shiftKey` false both are dropped (a
   * keyup lost outside the window). ShiftRight is tracked in `held` only so that, outside a clear, right Shift alone
   * never sneaks; it is not a handled key and is never preventDefaulted.
   */
  const syncShift = (e: MouseEvent | KeyboardEvent): void => {
    if (e.shiftKey === true) {
      if (!state.held.has('ShiftLeft') && !state.held.has('ShiftRight')) state.held.add('ShiftLeft');
    } else if (e.shiftKey === false) {
      state.held.delete('ShiftLeft');
      state.held.delete('ShiftRight');
    }
  };

  const onKeyDown = (e: Event): void => {
    const k = e as KeyboardEvent;
    if (k.code === 'ShiftRight') state.held.add('ShiftRight');
    syncShift(k);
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
  /**
   * Releases the key. A Shift keyup that reports no Shift still down (`shiftKey` false) drops both Shift codes: after a
   * clear a held right Shift is stored as ShiftLeft (syncShift), so deleting only ShiftRight would leave the sneak on.
   * A Shift keyup with the other Shift still down drops only its own code.
   */
  const onKeyUp = (e: Event): void => {
    const k = e as KeyboardEvent;
    state.held.delete(k.code);
    if ((k.code === 'ShiftLeft' || k.code === 'ShiftRight') && k.shiftKey === false) {
      state.held.delete('ShiftLeft');
      state.held.delete('ShiftRight');
    }
  };
  const onMouseMove = (e: Event): void => {
    if (!locked()) return;
    state.mouseDx += (e as MouseEvent).movementX;
    syncShift(e as MouseEvent);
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
    const dy = (e as WheelEvent).deltaY;
    if (!locked() || !dy) return; // 0 (and NaN) is no step
    if (lastWheelStep !== null && e.timeStamp - lastWheelStep < WHEEL_COOLDOWN_MS) return;
    lastWheelStep = e.timeStamp;
    state.wheel = dy > 0 ? 1 : -1;
  };
  const onBlur = (): void => {
    state.held.clear();
    state.mouseDx = 0;
    state.fire = false;
    state.firePressed = false;
    state.usePressed = false;
    state.select = undefined;
    state.wheel = 0;
    lastWheelStep = null;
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
