import type { LevelObject } from '../../src/level/types';
import { parseLevel } from '../../src/level/parse';

type LightObj = Extract<LevelObject, { type: 'light' }>;

export function levelOf(grid: string[], lights: Pick<LightObj, 'x' | 'y'>[], extra?: Partial<LightObj>) {
  return parseLevel({
    id: 't',
    name: 'T',
    grid,
    objects: lights.map((l) => ({ type: 'light', color: 'warm', mode: 'steady', ...extra, ...l }) as LightObj),
    player: { x: 1.5, y: 1.5, facing: 'E' },
  });
}
