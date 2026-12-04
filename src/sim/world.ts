import type { Vec2 } from '../core/math';
import { createRng } from '../core/rng';
import { Grid } from '../level/grid';
import type { ParsedLevel } from '../level/parse';
import type { Facing } from '../level/types';
import { updateAlarm } from './alarm';
import { assignPartners, updateEnemies } from './ai/fsm';
import { updateDoors } from './doors';
import { movePlayer } from './movement';
import { hearPlayerShots } from './noise';
import { updatePickups } from './pickups';
import { updatePushwalls } from './pushwalls';
import { tryUse } from './use';
import { updatePlayerWeapon } from './weapons';
import { ENEMY_HEALTH } from './tuning';
import type { Command, Door, Enemy, LightState, Loadout, Pickup, Pushwall, SimEvent, World } from './types';

export const IDLE: Command = { forward: 0, strafe: 0, turn: 0, fire: false, use: false };

export const DEFAULT_LOADOUT: Loadout = { health: 100, ammo: 16, weapons: ['knife', 'pistol'], current: 'pistol' };

/** `lastShotTick` (player and enemies) and `deathTick` before the event: far enough back that no animation is running. */
const NEVER_SHOT = -1e9;

const FACING_ANGLE: Record<Facing, number> = { N: -Math.PI / 2, E: 0, S: Math.PI / 2, W: Math.PI };

const tileCentre = (p: Vec2): Vec2 => ({ x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5 });

function newEnemy(
  id: number,
  kind: Enemy['kind'],
  x: number,
  y: number,
  angle: number,
  state: Enemy['state'],
  patrol: Vec2[],
): Enemy {
  return {
    id,
    kind,
    pos: { x, y },
    angle,
    health: ENEMY_HEALTH[kind],
    state,
    stateTime: 0,
    patrol,
    patrolIdx: 0,
    patrolDir: 1,
    path: [],
    reaction: 0,
    cooldown: 0,
    shots: 0,
    repath: 0,
    blocked: 0,
    giveWay: 0,
    stall: 0,
    walk: 0,
    moved: false,
    lastShotTick: NEVER_SHOT,
    deathTick: NEVER_SHOT,
    pause: 0,
    home: { pos: { x, y }, angle, patrol: patrol.map((p) => ({ x: p.x, y: p.y })) },
    returnHome: false,
    yields: 0,
  };
}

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
      // Waypoints name tiles (as in level/validate.ts); enemies walk to the tile centres.
      const patrol = (o.patrol ?? []).map(tileCentre);
      enemies.push(newEnemy(enemies.length, o.kind, o.x, o.y, FACING_ANGLE[o.facing], patrol.length >= 1 ? 'patrol' : 'stand', patrol));
    } else if (o.type === 'boss') {
      const boss = newEnemy(enemies.length, 'boss', o.x, o.y, FACING_ANGLE[o.facing], 'stand', []);
      boss.bossId = o.id;
      enemies.push(boss);
    } else if (o.type === 'light') {
      lights.push({ id: lights.length, broken: o.mode === 'broken' });
    } else if (o.type === 'pickup') {
      pickups.push({ kind: o.kind, pos: { x: o.x, y: o.y }, taken: false });
    }
  }

  assignPartners(enemies);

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
      moved: false,
    },
    enemies,
    doors,
    pushwalls,
    pickups,
    lights,
    alarm: { active: false, tick: 0 },
    playerShots: [],
    events: [],
    status: 'playing',
    stats: { kills: 0, enemies: enemies.length, secrets: 0, secretsTotal: pushwalls.length },
  };
}

/**
 * Advances the simulation by one fixed tick. Does nothing unless the game is still playing. Order: move → pickups
 * (what the player walked onto this tick, R14b) → weapon → noise (enemies react to this tick's player shot before the
 * AI runs, R13b) → enemies → alarm → use → doors → pushwalls.
 */
export function step(world: World, cmd: Command): void {
  if (world.status !== 'playing') return;
  movePlayer(world, cmd);
  updatePickups(world);
  const weaponEvents = world.events.length;
  updatePlayerWeapon(world, cmd);
  hearPlayerShots(world, weaponEvents);
  updateEnemies(world);
  updateAlarm(world);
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
