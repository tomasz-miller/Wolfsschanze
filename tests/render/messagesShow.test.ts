import { describe, expect, it } from 'vitest';
import { MESSAGE_SEC, MessageTracker } from '../../src/render/messages';
import { TEXT } from '../../src/ui/text';

describe('MessageTracker.show', () => {
  it('shows a given text like a sim message, and a sim message replaces it', () => {
    const m = new MessageTracker();
    m.show(TEXT.devGodOn, 5);
    expect(m.sample(5)?.text).toBe('God mode on');
    expect(m.sample(5 + MESSAGE_SEC)).toBeNull();
    m.show(TEXT.devAllWeapons, 10);
    expect(m.sample(10)?.text).toBe('All weapons');
    m.track([{ t: 'exitLocked' }], 11);
    expect(m.sample(11)?.text).toBe(TEXT.liftLocked);
    expect(TEXT.devGodOff).toBe('God mode off');
  });
});
