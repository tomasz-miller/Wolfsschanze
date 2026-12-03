import { createRng } from '../core/rng';
import { Grid } from '../level/grid';
import type { ParsedLevel } from '../level/parse';
import type { Facing } from '../level/types';
import { updateDoors } from './doors';
import { movePlayer } from './movement';
import { updatePushwalls } from './pushwalls';
import { tryUse } from './use';
import { updatePlayerWeapon } from './weapons';
import { ENEMY_HEALTH } from './tuning';
import type { Command, Door, Enemy, LightState, Loadout, Pickup, Pushwall, SimEvent, World } from './types';

export const IDLE: Command = { forward: 0, strafe: 0, turn: 0, fire: false, use: false };

export const DEFAULT_LOADOUT: Loadout = { health: 100, ammo: 16, weapons: ['knife', 'pistol'], current: 'pistol' };

/** `lastShotTick` before the first attack: far enough back that no animation is running. */
const NEVER_SHOT = -1e9;

const FACING_ANGLE: Record<Facing, number> = { N: -Math.PI / 2, E: 0, S: Math.PI / 2, W: Math.PI };

export function createWorld(level: ParsedLevel, seed: number, loadout: Loadout): World {
  const grid = new Grid(level);
  const { source } = level;

  const doors: Door[] = [];
  const pushwalls: Pushwall[] = [];
  for (let y = 0; y < level.height; y++) {
    for (let x = 0; x < level.width; x++) {
      const t = grid.tile(x, y);
      if (t === 'door' || t === 'brassDoor' || t === 'ironDoor') {
        const lock = t === 'brassDoor' ? 'brass' : t === 'ironDoor' ? 'iron' : 'none';
        doors.push({ x, y, lock, open: 0, state: 'closed', timer: 0 });
      } else if (t === 'pushwall') {
        pushwalls.push({ x, y, dir: { x: 0, y: 0 }, offset: 0, active: false, done: false });
      }
    }
  }

  const enemies: Enemy[] = [];
  const lights: LightState[] = [];
  const pickups: Pickup[] = [];
  for (const o of source.objects) {
    if (o.type === 'enemy') {
      enemies.push({
        id: enemies.length,
        kind: o.kind,
        pos: { x: o.x, y: o.y },
        angle: FACING_ANGLE[o.facing],
        health: ENEMY_HEALTH[o.kind],
        state: o.patrol && o.patrol.length >= 1 ? 'patrol' : 'stand',
      });
    } else if (o.type === 'boss') {
      enemies.push({
        id: enemies.length,
        kind: 'boss',
        pos: { x: o.x, y: o.y },
        angle: FACING_ANGLE[o.facing],
        health: ENEMY_HEALTH.boss,
        state: 'stand',
      });
    } else if (o.type === 'light') {
      lights.push({ id: lights.length, broken: o.mode === 'broken' });
    } else if (o.type === 'pickup') {
      pickups.push({ kind: o.kind, pos: { x: o.x, y: o.y }, taken: false });
    }
  }

  return {
    tick: 0,
    rng: createRng(seed),
    level,
    grid,
    player: {
      pos: { x: Math.floor(source.player.x) + 0.5, y: Math.floor(source.player.y) + 0.5 },
      angle: FACING_ANGLE[source.player.facing],
      health: loadout.health,
      ammo: loadout.ammo,
      weapons: loadout.weapons.slice(),
      current: loadout.current,
      keys: { brass: false, iron: false },
      cooldown: 0,
      fireHeld: false,
      firePending: false,
      lastShotTick: NEVER_SHOT,
      lastShotWeapon: loadout.current,
      god: false,
    },
    enemies,
    doors,
    pushwalls,
    pickups,
    lights,
    alarm: { active: false, tick: 0 },
    events: [],
    status: 'playing',
    stats: { kills: 0, enemies: enemies.length, secrets: 0, secretsTotal: pushwalls.length },
  };
}

/** Advances the simulation by one fixed tick. Does nothing unless the game is still playing. */
export function step(world: World, cmd: Command): void {
  if (world.status !== 'playing') return;
  movePlayer(world, cmd);
  updatePlayerWeapon(world, cmd);
  if (cmd.use) tryUse(world);
  updateDoors(world);
  updatePushwalls(world);
  world.tick++;
}

/** Returns the pending events and replaces the list with an empty one. */
export function takeEvents(world: World): SimEvent[] {
  const events = world.events;
  world.events = [];
  return events;
}
