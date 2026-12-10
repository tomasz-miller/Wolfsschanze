import { describe, expect, it } from 'vitest';
import { lockGranted, loopChange, screenChange, type Effect } from '../../src/game/flow';
import type { UiAction } from '../../src/ui/menu';
import type { Screen } from '../../src/ui/screens';

const fx = (prev: Screen, next: Screen, action: UiAction | null = null): Effect[] => screenChange(prev, next, action);

describe('screenChange: what the game does on each input result', () => {
  it('New Game and Continue start a session and reset per-level state; Continue plays at once and asks for the lock', () => {
    expect(fx('title', 'intro', 'newGame')).toEqual(['newSession', 'resetLevel', 'exitLock']);
    expect(fx('title', 'playing', 'continue')).toEqual(['continueSession', 'resetLevel', 'blur', 'requestLock']);
  });

  it('the intro goes to play without a reset (New Game did it), dropping held input and asking for the lock', () => {
    expect(fx('intro', 'playing', 'anyKey')).toEqual(['blur', 'requestLock']);
  });

  it('death restarts and the summary goes to the next level, both resetting; the lock they kept is asked for again', () => {
    expect(fx('dead', 'playing', 'anyKey')).toEqual(['restartLevel', 'resetLevel', 'blur', 'requestLock']);
    expect(fx('summary', 'playing', 'anyKey')).toEqual(['nextLevel', 'resetLevel', 'blur', 'requestLock']);
  });

  it('leaving play drops held input and freezes the frame; the pause releases the lock, death and summary keep it', () => {
    expect(fx('playing', 'paused')).toEqual(['blur', 'freeze', 'exitLock']);
    expect(fx('playing', 'dead')).toEqual(['blur', 'freeze']);
    expect(fx('playing', 'summary')).toEqual(['blur', 'freeze']);
  });

  it('Resume plays and asks for the lock; Quit drops the session, resets, rereads the save and releases the lock', () => {
    expect(fx('paused', 'playing', 'resume')).toEqual(['blur', 'requestLock']);
    expect(fx('paused', 'playing')).toEqual(['blur', 'requestLock']);
    expect(fx('paused', 'title', 'quit')).toEqual(['dropSession', 'resetLevel', 'refreshSave', 'exitLock']);
  });

  it('options round trips release the lock and never reset; back to the title rereads the save', () => {
    expect(fx('title', 'options')).toEqual(['exitLock']);
    expect(fx('options', 'title')).toEqual(['refreshSave', 'exitLock']);
    expect(fx('paused', 'options')).toEqual(['exitLock']);
    expect(fx('options', 'paused')).toEqual(['exitLock']);
  });

  it('without a screen change: options are applied and saved, a click asks for the lock, a hover does nothing', () => {
    expect(fx('options', 'options', 'options')).toEqual(['applyOptions']);
    expect(fx('playing', 'playing', 'lock')).toEqual(['requestLock']);
    expect(fx('title', 'title')).toEqual([]);
    expect(fx('dead', 'dead')).toEqual([]);
  });

  it('every level change resets, and only level changes do', () => {
    const screens: Screen[] = ['title', 'intro', 'playing', 'paused', 'dead', 'summary', 'options'];
    const actions: (UiAction | null)[] = [null, 'newGame', 'continue', 'resume', 'quit', 'anyKey', 'lock', 'options'];
    for (const p of screens) {
      for (const n of screens) {
        for (const a of actions) {
          const e = screenChange(p, n, a);
          const levelChange =
            a === 'newGame' || a === 'continue' || a === 'quit' || (a === 'anyKey' && (p === 'dead' || p === 'summary'));
          expect(e.includes('resetLevel'), `${p}->${n} ${a}`).toBe(levelChange);
          // The sim starts or stops exactly when play is entered or left, and only then is held input dropped.
          expect(e.includes('blur'), `${p}->${n} ${a}`).toBe(p !== n && (p === 'playing' || n === 'playing'));
          expect(e.includes('requestLock') && e.includes('exitLock')).toBe(false);
        }
      }
    }
  });
});

describe('lockGranted', () => {
  it('playing starts the sim with fresh input; death and summary keep it; any other screen releases a late grant', () => {
    expect(lockGranted('playing')).toEqual(['blur']);
    expect(lockGranted('dead')).toEqual([]);
    expect(lockGranted('summary')).toEqual([]);
    for (const s of ['title', 'intro', 'paused', 'options'] as const) expect(lockGranted(s)).toEqual(['exitLock']);
  });
});

describe('loopChange: the siren sounds only while playing', () => {
  const screens: Screen[] = ['title', 'intro', 'playing', 'paused', 'dead', 'summary', 'options'];

  it('leaving play (pause, death, summary) mutes the loops', () => {
    expect(loopChange('playing', 'paused')).toEqual(['muteLoops']);
    expect(loopChange('playing', 'dead')).toEqual(['muteLoops']);
    expect(loopChange('playing', 'summary')).toEqual(['muteLoops']);
  });

  it('entering play (resume, intro, Continue, restart after death, next level) resumes them', () => {
    for (const p of ['paused', 'intro', 'title', 'dead', 'summary'] as const) {
      expect(loopChange(p, 'playing'), p).toEqual(['resumeLoops']);
    }
  });

  it('no change of play, including a click that asks for the lock while playing, leaves them alone', () => {
    for (const p of screens) {
      for (const n of screens) {
        const e = loopChange(p, n);
        if (p === n || (p !== 'playing' && n !== 'playing')) expect(e, `${p}->${n}`).toEqual([]);
        else expect(e, `${p}->${n}`).toEqual([n === 'playing' ? 'resumeLoops' : 'muteLoops']);
      }
    }
  });
});
