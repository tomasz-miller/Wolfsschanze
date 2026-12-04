import type { LevelSource, Tile, WallTex } from './types';

export interface ParsedLevel {
  source: LevelSource;
  width: number;
  height: number;
  tiles: Tile[];
  /** Wall texture per tile; 'concrete' for '#', 'concreteSecret' for 'P' (concrete with a faint tell). */
  tex: WallTex[];
}

export class LevelParseError extends Error {
  readonly x: number;
  readonly y: number;

  constructor(message: string, x: number, y: number) {
    super(`${message} (x=${x}, y=${y})`);
    this.name = 'LevelParseError';
    this.x = x;
    this.y = y;
  }
}

const LEGEND: Readonly<Record<string, { tile: Tile; tex: WallTex }>> = {
  '.': { tile: 'empty', tex: 'concrete' },
  '#': { tile: 'wall', tex: 'concrete' },
  W: { tile: 'wall', tex: 'wood' },
  S: { tile: 'wall', tex: 'steel' },
  D: { tile: 'door', tex: 'door' },
  B: { tile: 'brassDoor', tex: 'brassDoor' },
  I: { tile: 'ironDoor', tex: 'ironDoor' },
  P: { tile: 'pushwall', tex: 'concreteSecret' },
  E: { tile: 'elevator', tex: 'elevator' },
  A: { tile: 'alarmSwitch', tex: 'alarmSwitch' },
};

/** Characters allowed on the outer border: solid and not openable. */
const BORDER_CHARS = new Set(['#', 'W', 'S', 'E', 'A']);

/** Parses a text level into flat tile/texture arrays. Throws LevelParseError on invalid input. */
export function parseLevel(src: LevelSource): ParsedLevel {
  const height = src.grid.length;
  if (height === 0) throw new LevelParseError('Empty grid', 0, 0);
  const width = (src.grid[0] ?? '').length;
  if (width === 0) throw new LevelParseError('Empty grid', 0, 0);

  const tiles: Tile[] = [];
  const tex: WallTex[] = [];

  for (let y = 0; y < height; y++) {
    const row = src.grid[y] ?? '';
    if (row.length !== width) {
      throw new LevelParseError(`Ragged row: length ${row.length}, expected ${width}`, row.length, y);
    }
    for (let x = 0; x < width; x++) {
      const ch = row.charAt(x);
      const entry = Object.hasOwn(LEGEND, ch) ? LEGEND[ch] : undefined;
      if (!entry) {
        throw new LevelParseError(`Unknown grid char '${ch}'`, x, y);
      }
      const onBorder = x === 0 || y === 0 || x === width - 1 || y === height - 1;
      if (onBorder && !BORDER_CHARS.has(ch)) {
        throw new LevelParseError(`Open border tile '${ch}'`, x, y);
      }
      tiles.push(entry.tile);
      tex.push(entry.tex);
    }
  }

  const requireEmpty = (what: string, px: number, py: number): void => {
    const tx = Math.floor(px);
    const ty = Math.floor(py);
    if (!(tx >= 0 && tx < width && ty >= 0 && ty < height)) {
      throw new LevelParseError(`${what} outside the grid`, tx, ty);
    }
    if (tiles[ty * width + tx] !== 'empty') {
      throw new LevelParseError(`${what} inside a non-empty tile`, tx, ty);
    }
  };

  requireEmpty('Player start', src.player.x, src.player.y);
  for (const obj of src.objects) {
    requireEmpty(`Object '${obj.type}'`, obj.x, obj.y);
  }

  return { source: src, width, height, tiles, tex };
}
