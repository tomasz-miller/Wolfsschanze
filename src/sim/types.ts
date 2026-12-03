import type { Vec2 } from '../core/math';
import type { Rng } from '../core/rng';
import type { Grid } from '../level/grid';
import type { EnemyKind, PickupKind } from '../level/types';
import type { ParsedLevel } from '../level/parse';

export type WeaponId = 'knife' | 'pistol' | 'lmg' | 'hmg';

export interface Command {
  forward: -1 | 0 | 1;
  /** +1 = right. */
  strafe: -1 | 0 | 1;
  /** Radians added to the player angle this tick. */
  turn: number;
  /** Trigger held: drives automatic weapons and the held-state press edge of single-shot weapons. */
  fire: boolean;
  /** Edge-triggered click since the last command (set only when true); single-shot weapons attack or buffer on it. */
  firePressed?: boolean;
  use: boolean;
  select?: WeaponId;
}

export interface Loadout {
  health: number;
  ammo: number;
  weapons: WeaponId[];
  current: WeaponId;
}

export interface Player {
  pos: Vec2;
  /** 0 = +x (east), PI/2 = +y (south, grid rows grow downwards). */
  angle: number;
  health: number;
  ammo: number;
  weapons: WeaponId[];
  current: WeaponId;
  keys: { brass: boolean; iron: boolean };
  /** Seconds until the current weapon may attack again; never stored below 0. */
  cooldown: number;
  /** `cmd.fire` of the previous tick, for press-edge detection of single-shot weapons. */
  fireHeld: boolean;
  /** A single-shot press arrived during cooldown and fires as soon as the weapon is ready (at most one is kept). */
  firePending: boolean;
  /** Tick of the last attack (knife included); drives the weapon view's fire frame. */
  lastShotTick: number;
  /** Weapon of the last attack; differs from `current` after the last bullet switched to the knife. */
  lastShotWeapon: WeaponId;
  god: boolean;
}

export interface Door {
  x: number;
  y: number;
  lock: 'none' | 'brass' | 'iron';
  /** 0 = closed, 1 = fully open. */
  open: number;
  state: 'closed' | 'opening' | 'open' | 'closing';
  timer: number;
}

export interface Pushwall {
  x: number;
  y: number;
  dir: Vec2;
  /** Distance moved, 0..2 tiles. */
  offset: number;
  active: boolean;
  done: boolean;
}

export type AiState =
  | 'stand'
  | 'patrol'
  | 'alerted'
  | 'chase'
  | 'attack'
  | 'runToAlarm'
  | 'search'
  | 'pain'
  | 'dead';

// Later tasks add fields here; hashWorld covers them automatically.
export interface Enemy {
  id: number;
  kind: EnemyKind | 'boss';
  pos: Vec2;
  angle: number;
  health: number;
  state: AiState;
}

export interface LightState {
  id: number;
  broken: boolean;
}

export interface Pickup {
  kind: PickupKind;
  pos: Vec2;
  taken: boolean;
}

export type SimEvent =
  | { t: 'shot'; by: 'player' | number; weapon: WeaponId; pos: Vec2 }
  | { t: 'hit'; target: 'player' | number; dmg: number }
  | { t: 'door'; x: number; y: number; open: boolean }
  | { t: 'locked'; key: 'brass' | 'iron' }
  | { t: 'pushwall'; x: number; y: number }
  | { t: 'pickup'; kind: PickupKind }
  | { t: 'alert'; enemy: number }
  | { t: 'death'; enemy: number }
  | { t: 'bark'; enemy: number }
  | { t: 'alarm' }
  | { t: 'lampBroken'; light: number }
  | { t: 'bossDown' }
  | { t: 'exitLocked' }
  | { t: 'levelComplete' }
  | { t: 'playerDied' };

export interface World {
  tick: number;
  rng: Rng;
  level: ParsedLevel;
  grid: Grid;
  player: Player;
  enemies: Enemy[];
  doors: Door[];
  pushwalls: Pushwall[];
  pickups: Pickup[];
  lights: LightState[];
  alarm: { active: boolean; tick: number };
  events: SimEvent[];
  status: 'playing' | 'dead' | 'complete';
  stats: { kills: number; enemies: number; secrets: number; secretsTotal: number };
}
