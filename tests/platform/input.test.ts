import { describe, expect, it } from 'vitest';
import { WHEEL_COOLDOWN_MS, commandFromInput, createInput } from '../../src/platform/input';
import type { InputState } from '../../src/platform/input';
import { createGameLoop, splitFrameCommand } from '../../src/platform/loop';
import type { Command } from '../../src/sim/types';
import { IDLE } from '../../src/sim/world';

function state(over: Partial<InputState> = {}): InputState {
  return { held: new Set<string>(), mouseDx: 0, fire: false, usePressed: false, wheel: 0, ...over };
}

function ev(type: string, props: Record<string, unknown> = {}): Event {
  return Object.assign(new Event(type, { cancelable: true }), props);
}

function setup() {
  const target = new EventTarget();
  const win = new EventTarget();
  const doc = new EventTarget();
  const input = createInput(target as unknown as HTMLElement, win as unknown as Window, doc as unknown as Document);
  return { target, win, doc, input };
}

describe('commandFromInput', () => {
  it('W maps to forward 1', () => {
    expect(commandFromInput(state({ held: new Set(['KeyW']) }), 1).forward).toBe(1);
  });
  it('S maps to forward -1', () => {
    expect(commandFromInput(state({ held: new Set(['KeyS']) }), 1).forward).toBe(-1);
  });
  it('A and D cancel out', () => {
    expect(commandFromInput(state({ held: new Set(['KeyA', 'KeyD']) }), 1).strafe).toBe(0);
    expect(commandFromInput(state({ held: new Set(['KeyD']) }), 1).strafe).toBe(1);
    expect(commandFromInput(state({ held: new Set(['KeyA']) }), 1).strafe).toBe(-1);
  });
  it('ShiftLeft maps to sneak; without it the field is absent; ShiftRight does not sneak', () => {
    expect(commandFromInput(state({ held: new Set(['ShiftLeft', 'KeyW']) }), 1).sneak).toBe(true);
    expect('sneak' in commandFromInput(state({ held: new Set(['KeyW']) }), 1)).toBe(false);
    expect('sneak' in commandFromInput(state({ held: new Set(['ShiftRight', 'KeyW']) }), 1)).toBe(false);
  });
  it('mouse delta maps to turn', () => {
    expect(commandFromInput(state({ mouseDx: 100 }), 1).turn).toBeCloseTo(0.25);
    expect(commandFromInput(state({ mouseDx: -100 }), 2).turn).toBeCloseTo(-0.5);
  });
});

describe('createInput', () => {
  it('blur clears held keys', () => {
    const { target, win, doc, input } = setup();
    (doc as unknown as { pointerLockElement: unknown }).pointerLockElement = target;
    win.dispatchEvent(ev('keydown', { code: 'KeyW', repeat: false }));
    win.dispatchEvent(ev('keydown', { code: 'Space', repeat: false }));
    target.dispatchEvent(ev('mousedown', { button: 0 }));
    win.dispatchEvent(ev('mousemove', { movementX: 50 }));
    input.onBlur();
    expect(input.consumeCommand(1)).toEqual({ forward: 0, strafe: 0, turn: 0, fire: false, use: false });

    // same through the real window 'blur' listener
    win.dispatchEvent(ev('keydown', { code: 'KeyW', repeat: false }));
    win.dispatchEvent(ev('keydown', { code: 'Space', repeat: false }));
    target.dispatchEvent(ev('mousedown', { button: 0 }));
    win.dispatchEvent(ev('mousemove', { movementX: 50 }));
    win.dispatchEvent(ev('blur'));
    const c = input.consumeCommand(1);
    expect(c.forward).toBe(0);
    expect(c.fire).toBe(false);
    expect(c.turn).toBe(0);
    expect(c.use).toBe(false);
    input.dispose();
  });

  it('ShiftLeft is held across commands, released by keyup and cleared by blur', () => {
    const { target, win, doc, input } = setup();
    (doc as unknown as { pointerLockElement: unknown }).pointerLockElement = target;
    const down = ev('keydown', { code: 'ShiftLeft', repeat: false });
    win.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(input.consumeCommand(1).sneak).toBe(true);
    expect(input.consumeCommand(1).sneak).toBe(true);
    win.dispatchEvent(ev('keyup', { code: 'ShiftLeft' }));
    expect('sneak' in input.consumeCommand(1)).toBe(false);

    win.dispatchEvent(ev('keydown', { code: 'ShiftLeft', repeat: false }));
    input.onBlur();
    expect('sneak' in input.consumeCommand(1)).toBe(false);

    const right = ev('keydown', { code: 'ShiftRight', repeat: false });
    win.dispatchEvent(right);
    expect(right.defaultPrevented).toBe(false);
    expect('sneak' in input.consumeCommand(1)).toBe(false);
    input.dispose();
  });

  it('a Shift held through onBlur is restored by a locked mousemove or a keydown that reports shiftKey', () => {
    const { target, win, doc, input } = setup();
    (doc as unknown as { pointerLockElement: unknown }).pointerLockElement = target;
    win.dispatchEvent(ev('keydown', { code: 'ShiftLeft', repeat: false, shiftKey: true }));
    input.onBlur();
    expect('sneak' in input.consumeCommand(1)).toBe(false);
    // Modifiers do not auto-repeat keydown: the next mousemove is the first sign that Shift is still down.
    win.dispatchEvent(ev('mousemove', { movementX: 5, shiftKey: true }));
    expect(input.consumeCommand(1).sneak).toBe(true);

    input.onBlur();
    win.dispatchEvent(ev('keydown', { code: 'KeyW', repeat: true, shiftKey: true }));
    const c = input.consumeCommand(1);
    expect(c.sneak).toBe(true);
    expect(c.forward).toBe(1);
    input.dispose();
  });

  it('a stale ShiftLeft is removed by an event that reports no Shift', () => {
    const { target, win, doc, input } = setup();
    (doc as unknown as { pointerLockElement: unknown }).pointerLockElement = target;
    // The keyup was lost (for example released outside the window): an event with shiftKey false clears it.
    win.dispatchEvent(ev('keydown', { code: 'ShiftLeft', repeat: false, shiftKey: true }));
    win.dispatchEvent(ev('mousemove', { movementX: 5, shiftKey: false }));
    expect('sneak' in input.consumeCommand(1)).toBe(false);

    win.dispatchEvent(ev('keydown', { code: 'ShiftLeft', repeat: false, shiftKey: true }));
    win.dispatchEvent(ev('keydown', { code: 'KeyW', repeat: false, shiftKey: false }));
    const c = input.consumeCommand(1);
    expect('sneak' in c).toBe(false);
    expect(c.forward).toBe(1);
    input.dispose();
  });

  it('right Shift alone does not sneak in normal play, even on events that report shiftKey', () => {
    const { target, win, doc, input } = setup();
    (doc as unknown as { pointerLockElement: unknown }).pointerLockElement = target;
    win.dispatchEvent(ev('keydown', { code: 'ShiftRight', repeat: false, shiftKey: true }));
    win.dispatchEvent(ev('mousemove', { movementX: 5, shiftKey: true }));
    win.dispatchEvent(ev('keydown', { code: 'KeyW', repeat: false, shiftKey: true }));
    expect('sneak' in input.consumeCommand(1)).toBe(false);
    // Left Shift pressed too sneaks; releasing it while right Shift stays down stops the sneak.
    win.dispatchEvent(ev('keydown', { code: 'ShiftLeft', repeat: false, shiftKey: true }));
    expect(input.consumeCommand(1).sneak).toBe(true);
    win.dispatchEvent(ev('keyup', { code: 'ShiftLeft', shiftKey: true }));
    win.dispatchEvent(ev('mousemove', { movementX: 5, shiftKey: true }));
    expect('sneak' in input.consumeCommand(1)).toBe(false);
    input.dispose();
  });

  it('ShiftLeft is not preventDefaulted without the pointer lock', () => {
    const { win, input } = setup();
    const down = ev('keydown', { code: 'ShiftLeft', repeat: false });
    win.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(false);
    input.dispose();
  });

  it('mouse movement only counts while pointer-locked', () => {
    const { target, win, doc, input } = setup();
    win.dispatchEvent(ev('mousemove', { movementX: 40 }));
    expect(input.consumeCommand(1).turn).toBe(0);
    (doc as unknown as { pointerLockElement: unknown }).pointerLockElement = target;
    win.dispatchEvent(ev('mousemove', { movementX: 40 }));
    expect(input.consumeCommand(1).turn).toBeCloseTo(0.1);
  });

  it('a right Shift restored after onBlur ends the sneak on its keyup', () => {
    const { target, win, doc, input } = setup();
    (doc as unknown as { pointerLockElement: unknown }).pointerLockElement = target;
    win.dispatchEvent(ev('keydown', { code: 'ShiftRight', repeat: false, shiftKey: true }));
    input.onBlur();
    // The held right Shift comes back as ShiftLeft on the first locked mousemove.
    win.dispatchEvent(ev('mousemove', { movementX: 5, shiftKey: true }));
    win.dispatchEvent(ev('keydown', { code: 'KeyW', repeat: false, shiftKey: true }));
    expect(input.consumeCommand(1).sneak).toBe(true);
    // Releasing it reports a ShiftRight keyup with no Shift left down: the sneak ends at once, W stays held.
    win.dispatchEvent(ev('keyup', { code: 'ShiftRight', shiftKey: false }));
    const c = input.consumeCommand(1);
    expect('sneak' in c).toBe(false);
    expect(c.forward).toBe(1);
    input.dispose();
  });

  it('a mousemove without the pointer lock never changes Shift, whatever shiftKey says', () => {
    const { win, input } = setup();
    win.dispatchEvent(ev('mousemove', { movementX: 5, shiftKey: true }));
    expect([...input.state.held]).toEqual([]);
    expect('sneak' in input.consumeCommand(1)).toBe(false);

    win.dispatchEvent(ev('keydown', { code: 'ShiftLeft', repeat: false, shiftKey: true }));
    win.dispatchEvent(ev('mousemove', { movementX: 5, shiftKey: false }));
    expect([...input.state.held]).toEqual(['ShiftLeft']);
    expect(input.consumeCommand(1).sneak).toBe(true);
    input.dispose();
  });

  it('Space is edge-triggered: key repeat does not set use again', () => {
    const { win, input } = setup();
    win.dispatchEvent(ev('keydown', { code: 'Space', repeat: false }));
    expect(input.consumeCommand(1).use).toBe(true);
    win.dispatchEvent(ev('keydown', { code: 'Space', repeat: true }));
    expect(input.consumeCommand(1).use).toBe(false);
  });

  it('Digit1..4 select weapons and consume resets one-shot fields', () => {
    const { win, input } = setup();
    const ids = ['knife', 'pistol', 'lmg', 'hmg'] as const;
    ids.forEach((id, i) => {
      win.dispatchEvent(ev('keydown', { code: `Digit${i + 1}`, repeat: false }));
      expect(input.consumeCommand(1).select).toBe(id);
      expect(input.consumeCommand(1).select).toBeUndefined();
    });
  });

  it('held keys and fire persist across consume; keyup releases', () => {
    const { target, win, doc, input } = setup();
    (doc as unknown as { pointerLockElement: unknown }).pointerLockElement = target;
    win.dispatchEvent(ev('keydown', { code: 'KeyW', repeat: false }));
    target.dispatchEvent(ev('mousedown', { button: 0 }));
    input.consumeCommand(1);
    const c = input.consumeCommand(1);
    expect(c.forward).toBe(1);
    expect(c.fire).toBe(true);
    win.dispatchEvent(ev('keyup', { code: 'KeyW' }));
    win.dispatchEvent(ev('mouseup', { button: 0 }));
    const d = input.consumeCommand(1);
    expect(d.forward).toBe(0);
    expect(d.fire).toBe(false);
  });

  it('dispose removes listeners', () => {
    const { win, input } = setup();
    input.dispose();
    win.dispatchEvent(ev('keydown', { code: 'KeyW', repeat: false }));
    expect(input.consumeCommand(1).forward).toBe(0);
  });
});

describe('splitFrameCommand', () => {
  it('first step gets the full command, later sub-steps keep movement/fire only', () => {
    const cmd = { forward: 1, strafe: -1, turn: 0.3, fire: true, use: true, select: 'lmg' } as const;
    const a = splitFrameCommand(cmd, 0);
    expect(a).toBe(cmd);
    const b = splitFrameCommand(cmd, 1);
    expect(b).toEqual({ forward: 1, strafe: -1, turn: 0, fire: true, use: false });
    expect(splitFrameCommand(IDLE, 3)).toEqual(IDLE);
  });
});

describe('splitFrameCommand with sneak', () => {
  it('later sub-steps keep sneak, and add no sneak field when the command has none', () => {
    const cmd: Command = { forward: 1, strafe: 0, turn: 0.3, fire: false, use: true, sneak: true };
    expect(splitFrameCommand(cmd, 1)).toEqual({ forward: 1, strafe: 0, turn: 0, fire: false, use: false, sneak: true });
    expect('sneak' in splitFrameCommand({ ...IDLE, forward: 1 }, 1)).toBe(false);
  });
});

describe('game loop input consumption', () => {
  function harness() {
    const { target, win, doc, input } = setup();
    (doc as unknown as { pointerLockElement: unknown }).pointerLockElement = target;
    let cb: ((t: number) => void) | undefined;
    const cmds: Command[] = [];
    const loop = createGameLoop(
      {
        readCommand: () => input.consumeCommand(1),
        step: (c) => cmds.push(c),
        render: () => undefined,
        isPaused: () => false,
      },
      {
        raf: (f) => {
          cb = f;
          return 1;
        },
        caf: () => undefined,
        now: () => 0,
      },
    );
    const frame = (t: number): void => {
      const f = cb;
      if (!f) throw new Error('no frame scheduled');
      f(t);
    };
    return { win, loop, cmds, frame };
  }

  it('sub-tick frames keep mouse turn, use and select for the next stepping frame', () => {
    const { win, loop, cmds, frame } = harness();
    loop.start();
    win.dispatchEvent(ev('mousemove', { movementX: 100 }));
    win.dispatchEvent(ev('keydown', { code: 'Space', repeat: false }));
    win.dispatchEvent(ev('keydown', { code: 'Digit3', repeat: false }));
    frame(4); // 0.004 s: zero sim steps
    expect(cmds).toHaveLength(0);
    frame(20); // one step
    expect(cmds).toHaveLength(1);
    expect(cmds[0]?.turn).toBeCloseTo(0.25);
    expect(cmds[0]?.use).toBe(true);
    expect(cmds[0]?.select).toBe('lmg');
  });
});

describe('firePressed (fix 1a)', () => {
  it('mousedown sets firePressed until consumed', () => {
    const { target, win, doc, input } = setup();
    target.dispatchEvent(ev('mousedown', { button: 0 })); // not locked: ignored
    expect(input.consumeCommand(1).firePressed).toBeFalsy();
    (doc as unknown as { pointerLockElement: unknown }).pointerLockElement = target;
    target.dispatchEvent(ev('mousedown', { button: 0 }));
    win.dispatchEvent(ev('mouseup', { button: 0 })); // a click shorter than a frame
    const c = input.consumeCommand(1);
    expect(c.firePressed).toBe(true);
    expect(c.fire).toBe(false);
    expect(input.consumeCommand(1).firePressed).toBeFalsy();
    target.dispatchEvent(ev('mousedown', { button: 2 })); // right button does not fire
    expect(input.consumeCommand(1).firePressed).toBeFalsy();
    input.dispose();
  });

  it('a second click while fire is still held is a new press', () => {
    const { target, win, doc, input } = setup();
    (doc as unknown as { pointerLockElement: unknown }).pointerLockElement = target;
    target.dispatchEvent(ev('mousedown', { button: 0 }));
    expect(input.consumeCommand(1)).toMatchObject({ fire: true, firePressed: true });
    win.dispatchEvent(ev('mouseup', { button: 0 }));
    target.dispatchEvent(ev('mousedown', { button: 0 }));
    expect(input.consumeCommand(1)).toMatchObject({ fire: true, firePressed: true });
    expect(input.consumeCommand(1)).toMatchObject({ fire: true });
    input.dispose();
  });

  it('blur clears firePressed', () => {
    const { target, doc, input } = setup();
    (doc as unknown as { pointerLockElement: unknown }).pointerLockElement = target;
    target.dispatchEvent(ev('mousedown', { button: 0 }));
    input.onBlur();
    const c = input.consumeCommand(1);
    expect(c.firePressed).toBeFalsy();
    expect(c.fire).toBe(false);
  });

  it('commandFromInput carries firePressed', () => {
    expect(commandFromInput(state({ firePressed: true }), 1).firePressed).toBe(true);
    expect(commandFromInput(state(), 1).firePressed).toBeFalsy();
  });

  it('later sub-steps of a frame drop firePressed', () => {
    const cmd: Command = { ...IDLE, fire: true, firePressed: true };
    expect(splitFrameCommand(cmd, 0).firePressed).toBe(true);
    expect(splitFrameCommand(cmd, 1).firePressed).toBeFalsy();
  });
});

describe('game loop firePressed consumption (fix 1a)', () => {
  it('a click in a frame with zero sim steps reaches the next stepping frame once', () => {
    const { target, win, doc, input } = setup();
    (doc as unknown as { pointerLockElement: unknown }).pointerLockElement = target;
    let cb: ((t: number) => void) | undefined;
    const cmds: Command[] = [];
    const loop = createGameLoop(
      {
        readCommand: () => input.consumeCommand(1),
        step: (c) => cmds.push(c),
        render: () => undefined,
        isPaused: () => false,
      },
      {
        raf: (f) => {
          cb = f;
          return 1;
        },
        caf: () => undefined,
        now: () => 0,
      },
    );
    loop.start();
    target.dispatchEvent(ev('mousedown', { button: 0 }));
    win.dispatchEvent(ev('mouseup', { button: 0 }));
    cb!(4); // zero sim steps
    expect(cmds).toHaveLength(0);
    cb!(50); // three steps
    expect(cmds.map((c) => c.firePressed === true)).toEqual([true, false, false]);
  });
});

describe('mouse wheel weapon cycle', () => {
  const wheel = (deltaY: number, deltaMode = 0): Event => ev('wheel', { deltaY, deltaMode });
  /** A wheel event with a given timeStamp (ms); Event.timeStamp is a read-only getter, so define it. */
  const wheelAt = (timeStamp: number, deltaY: number): Event => {
    const e = ev('wheel', { deltaY, deltaMode: 0 });
    Object.defineProperty(e, 'timeStamp', { value: timeStamp });
    return e;
  };
  function lockedSetup() {
    const s = setup();
    (s.doc as unknown as { pointerLockElement: unknown }).pointerLockElement = s.target;
    return s;
  }
  /** Dispatches each [timeStamp, deltaY] and consumes one command after it (one frame each); returns the steps taken. */
  function steps(events: ReadonlyArray<readonly [number, number]>): number[] {
    const { target, input } = lockedSetup();
    const out: number[] = [];
    for (const [t, dy] of events) {
      target.dispatchEvent(wheelAt(t, dy));
      const c = input.consumeCommand(1).cycle;
      if (c !== undefined) out.push(c);
    }
    return out;
  }

  it('commandFromInput carries a pending wheel step as cycle', () => {
    expect(commandFromInput(state({ wheel: 1 }), 1).cycle).toBe(1);
    expect(commandFromInput(state({ wheel: -1 }), 1).cycle).toBe(-1);
    expect('cycle' in commandFromInput(state(), 1)).toBe(false);
  });

  it('WHEEL_COOLDOWN_MS is 150', () => {
    expect(WHEEL_COOLDOWN_MS).toBe(150);
  });

  it('recorded slow notches (one ±4 px event each, 2-3 s apart) are one step each', () => {
    expect(steps([[1000, 4]])).toEqual([1]);
    expect(steps([[1000, -4]])).toEqual([-1]);
    expect(
      steps([
        [1000, 4],
        [3500, 4],
        [5600, -4],
      ]),
    ).toEqual([1, 1, -1]);
  });

  it('recorded three slow notches 360-400 ms apart are three steps', () => {
    expect(
      steps([
        [10000, 4],
        [10360, 4],
        [10760, 4],
      ]),
    ).toEqual([1, 1, 1]);
  });

  it('recorded fast flick (75/376/549/609 px, 20 ms apart) is one step', () => {
    expect(
      steps([
        [20000, 75],
        [20020, 376],
        [20040, 549],
        [20060, 609],
      ]),
    ).toEqual([1]);
  });

  it('an event 149 ms after the last step is ignored, one at 150 ms steps', () => {
    expect(
      steps([
        [0, 4],
        [149, 4],
      ]),
    ).toEqual([1]);
    expect(
      steps([
        [0, 4],
        [150, 4],
      ]),
    ).toEqual([1, 1]);
  });

  it('the cooldown runs from the event that stepped, not from ignored ones', () => {
    expect(
      steps([
        [0, 4],
        [100, 4],
        [160, 4],
      ]),
    ).toEqual([1, 1]);
  });

  it('the opposite direction inside the cooldown is ignored', () => {
    expect(
      steps([
        [0, 4],
        [100, -4],
      ]),
    ).toEqual([1]);
    expect(
      steps([
        [0, -4],
        [100, 4],
      ]),
    ).toEqual([-1]);
  });

  it('magnitude and deltaMode do not matter, only the sign', () => {
    const { target, input } = lockedSetup();
    target.dispatchEvent(wheel(0.01, 0));
    expect(input.consumeCommand(1).cycle).toBe(1);
    input.onBlur();
    target.dispatchEvent(wheel(-3, 1));
    expect(input.consumeCommand(1).cycle).toBe(-1);
  });

  it('a page unit counts as a full step', () => {
    const { target, input } = lockedSetup();
    target.dispatchEvent(wheel(1, 2));
    expect(input.consumeCommand(1).cycle).toBe(1);
  });

  it('at most one step per command, however far the wheel went', () => {
    const { target, input } = lockedSetup();
    target.dispatchEvent(wheel(100));
    target.dispatchEvent(wheel(100));
    target.dispatchEvent(wheel(100));
    expect(input.consumeCommand(1).cycle).toBe(1);
    expect(input.consumeCommand(1).cycle).toBeUndefined();
  });

  it('two steps before one command keep the latest direction, still one step', () => {
    const { target, input } = lockedSetup();
    target.dispatchEvent(wheelAt(0, 4));
    target.dispatchEvent(wheelAt(200, -4));
    expect(input.consumeCommand(1).cycle).toBe(-1);
    expect(input.consumeCommand(1).cycle).toBeUndefined();
  });

  it('deltaY 0 does nothing and starts no cooldown', () => {
    const { target, input } = lockedSetup();
    target.dispatchEvent(wheelAt(0, 0));
    expect('cycle' in input.consumeCommand(1)).toBe(false);
    target.dispatchEvent(wheelAt(10, 4));
    expect(input.consumeCommand(1).cycle).toBe(1);
  });

  it('the wheel counts only while pointer-locked', () => {
    const { target, input } = setup();
    target.dispatchEvent(wheel(100));
    expect(input.consumeCommand(1).cycle).toBeUndefined();
    expect(input.state.wheel).toBe(0);
  });

  it('unlocked events are ignored and start no cooldown', () => {
    const { target, doc, input } = setup();
    target.dispatchEvent(wheelAt(0, 4));
    expect(input.consumeCommand(1).cycle).toBeUndefined();
    (doc as unknown as { pointerLockElement: unknown }).pointerLockElement = target;
    target.dispatchEvent(wheelAt(10, 4));
    expect(input.consumeCommand(1).cycle).toBe(1);
  });

  it('blur clears a pending step', () => {
    const { target, win, input } = lockedSetup();
    target.dispatchEvent(wheelAt(0, 4));
    win.dispatchEvent(ev('blur'));
    expect(input.consumeCommand(1).cycle).toBeUndefined();
    target.dispatchEvent(wheelAt(1000, 4));
    input.onBlur();
    expect(input.consumeCommand(1).cycle).toBeUndefined();
  });

  it('blur resets the cooldown', () => {
    const { target, win, input } = lockedSetup();
    target.dispatchEvent(wheelAt(0, 4));
    expect(input.consumeCommand(1).cycle).toBe(1);
    win.dispatchEvent(ev('blur'));
    target.dispatchEvent(wheelAt(50, 4));
    expect(input.consumeCommand(1).cycle).toBe(1);
    input.onBlur();
    target.dispatchEvent(wheelAt(100, -4));
    expect(input.consumeCommand(1).cycle).toBe(-1);
  });

  it('later sub-steps of a frame drop cycle', () => {
    const cmd: Command = { ...IDLE, cycle: 1 };
    expect(splitFrameCommand(cmd, 0).cycle).toBe(1);
    expect(splitFrameCommand(cmd, 1).cycle).toBeUndefined();
  });
});
