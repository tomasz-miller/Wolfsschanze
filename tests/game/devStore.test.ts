import { describe, expect, it } from 'vitest';
import { devCheat, sessionStoreFor } from '../../src/game/dev';
import { memoryStore } from '../../src/platform/storage';

describe('sessionStoreFor', () => {
  it('a ?give=all, ?level=boss or ?dev session saves to the memory store, a normal one to the real store', () => {
    const real = memoryStore();
    const mem = memoryStore();
    const none = { loadout: false, levels: false, dev: false };
    expect(sessionStoreFor(none, real, mem)).toBe(real);
    expect(sessionStoreFor({ ...none, loadout: true }, real, mem)).toBe(mem);
    expect(sessionStoreFor({ ...none, levels: true }, real, mem)).toBe(mem);
    expect(sessionStoreFor({ ...none, dev: true }, real, mem)).toBe(mem);
    expect(sessionStoreFor({ loadout: true, levels: true, dev: true }, real, mem)).toBe(mem);
  });
});

describe('devCheat', () => {
  it('maps F1-F3 to their cheats only when dev is enabled', () => {
    expect(devCheat('F1', true)).toBe('giveAll');
    expect(devCheat('F2', true)).toBe('god');
    expect(devCheat('F3', true)).toBe('frameTime');
    for (const code of ['F1', 'F2', 'F3']) expect(devCheat(code, false)).toBeNull();
    for (const code of ['F4', 'F12', 'KeyF', 'Digit1', 'Escape']) expect(devCheat(code, true)).toBeNull();
  });
});
