import { describe, expect, it } from 'vitest';
import { devFlags } from '../../src/game/dev';

describe('dev', () => {
  it('devFlags parses query', () => {
    expect(devFlags('')).toEqual({ enabled: false, sprites: false });
    expect(devFlags('?dev')).toEqual({ enabled: true, sprites: false });
    expect(devFlags('?dev=1')).toEqual({ enabled: true, sprites: false });
    expect(devFlags('?dev=sprites')).toEqual({ enabled: true, sprites: true });
    expect(devFlags('?give=all&dev')).toEqual({ enabled: true, sprites: false });
    expect(devFlags('?level=boss')).toEqual({ enabled: false, sprites: false });
  });
});
