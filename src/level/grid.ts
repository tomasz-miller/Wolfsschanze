import type { ParsedLevel } from './parse';
import type { Tile } from './types';

/** Mutable runtime view of a level's tiles (doors open, pushwalls move). Owns a copy of the tile array. */
export class Grid {
  readonly width: number;
  readonly height: number;
  private readonly tiles: Tile[];

  constructor(level: ParsedLevel) {
    this.width = level.width;
    this.height = level.height;
    this.tiles = level.tiles.slice();
  }

  /** Tile at integer coordinates; anything out of bounds is 'wall'. */
  tile(x: number, y: number): Tile {
    if (!this.inBounds(x, y)) return 'wall';
    return this.tiles[y * this.width + x] ?? 'wall';
  }

  /** Sets a tile; out-of-bounds writes are ignored. */
  setTile(x: number, y: number, t: Tile): void {
    if (!this.inBounds(x, y)) return;
    this.tiles[y * this.width + x] = t;
  }

  /** Read-only view of the current tiles in row-major order (for hashing and snapshots). */
  getTiles(): readonly Tile[] {
    return this.tiles;
  }

  private inBounds(x: number, y: number): boolean {
    return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < this.width && y >= 0 && y < this.height;
  }
}
