import { DT } from '../core/fixedStep';
import type { Vec2 } from '../core/math';
import { flood } from '../sim/flood';
import { isWalkable } from '../sim/ai/pathfind';
import { canSee } from '../sim/ai/perception';
import { squadOf } from '../sim/ai/tactics';
import { BURST_WINDOW } from '../sim/tuning';
import type { AiState, Enemy, OrderId, World } from '../sim/types';

/**
 * What a squad knows, for the tactical decision model (Task 4, spec criterion 2). Built only from the squad's own
 * perception: the player's position appears only as `playerSeenAt`, and only while a living member sees him; otherwise
 * the model gets each member's own `lastSeen`. Positions and distances are in tiles, rounded to 0.1. The sim has no
 * record of when `lastSeen` was set, so there is no `lastSeenAgeSec`.
 */
export interface SquadState {
  /** A short English summary of the fields below. */
  situation: string;
  /** Living members only, in id order. */
  members: MemberState[];
  /** The player's position, present only while a living member `canSee` him. */
  playerSeenAt?: [number, number];
  /**
   * Player firearm shots of the last 3 s (BURST_WINDOW) that any enemy heard, counts only, no positions. Garrison-wide
   * knowledge by design: a shot heard by an enemy of another squad counts too, as it does for the alarm burst.
   */
  heardShotsLast3s: number;
  alarm: 'on' | 'off';
  /**
   * BFS steps, over the tiles enemies plan with, from the nearest living member to the tile in front of the nearest
   * alarm switch; null without a switch or a route.
   */
  alarmSwitchSteps: number | null;
  /** Doors enemies can pass (unlocked, or locked but open) within DOOR_STEPS BFS steps of any living member. */
  doorsWithin8: number;
  /** An alert pair: whether both are alive; null for a lone enemy. */
  partnerAlive: boolean | null;
}

export interface MemberState {
  kind: Enemy['kind'];
  /** Rounded to an integer. */
  health: number;
  state: AiState;
  /** Position in tiles, rounded to 0.1. */
  tile: [number, number];
  seesPlayer: boolean;
  /** Where this member last saw (or heard, or was told of) the player; null if never. */
  lastSeen: [number, number] | null;
  distanceToLastSeen: number | null;
}

export type DecisionQuestion =
  | { type: 'choice'; instructions: string; criteria: Record<OrderId, string> }
  | { type: 'score'; instructions: string; criteria: readonly [string, string, string] };

/** The body of a decision request: `{ state, questions }`. */
export interface DecisionRequest {
  state: SquadState;
  questions: Record<'order' | 'aggression', DecisionQuestion>;
}

/**
 * The questions sent with every request. `order.criteria` keys are ORDER_IDS in that order (sim/ai/tactics.ts);
 * `aggression.criteria` are levels 0 cautious, 1 normal, 2 reckless.
 */
export const QUESTIONS = {
  order: {
    type: 'choice',
    instructions: 'Choose the squad order for the next few seconds of the gunfight.',
    criteria: {
      hold: 'Keep fighting as now: chase, shoot, search.',
      push: 'Close in on the player and press the attack.',
      flank: "Circle round to the player's last known spot from another side.",
      ambush: 'Wait beside the nearest door and shoot whoever comes through.',
      fallBack: 'Pull back to the partner or post and keep distance.',
      raiseAlarm: 'Run to the alarm switch and raise the alarm.',
    },
  },
  aggression: {
    type: 'score',
    instructions: 'How much risk the squad should take.',
    criteria: ['Cautious: keep distance, stay alive.', 'Normal: fight steadily.', 'Reckless: get close, ignore losses.'],
  },
} as const satisfies Record<'order' | 'aggression', DecisionQuestion>;

/** BFS radius for `doorsWithin8`. */
const DOOR_STEPS = 8;
const HEARD_TICKS = Math.round(BURST_WINDOW / DT);

const r1 = (v: number): number => Math.round(v * 10) / 10;
const pos = (p: Vec2): [number, number] => [r1(p.x), r1(p.y)];

const isDoor = (world: World, x: number, y: number): boolean => {
  const t = world.grid.tile(x, y);
  return t === 'door' || t === 'brassDoor' || t === 'ironDoor';
};

/**
 * Squad BFS: where enemies plan to walk (isWalkable, as A*): solid decor blocks, unlocked doors pass, a locked door
 * only while it is open at least DOOR_PASSABLE_OPEN.
 */
const open = (world: World) => (x: number, y: number): boolean => isWalkable(world, x, y);

/** The boss and the dogs he releases never form or join a squad (as squads() in sim/ai/tactics.ts). */
const inSquads = (e: Enemy): boolean => e.kind !== 'boss' && e.owner === undefined;

/** Empty tiles 4-adjacent to an alarmSwitch tile, row-major. */
function switchFronts(world: World): number[] {
  const { width, height } = world.grid;
  const fronts: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (world.grid.tile(x, y) !== 'empty') continue;
      const sw = (nx: number, ny: number): boolean => world.grid.tile(nx, ny) === 'alarmSwitch';
      if (sw(x + 1, y) || sw(x, y + 1) || sw(x - 1, y) || sw(x, y - 1)) fronts.push(y * width + x);
    }
  }
  return fronts;
}

function situation(s: Omit<SquadState, 'situation'>, total: number): string {
  if (s.members.length === 0) return 'No member alive.';
  const parts = [
    `${s.members.length} of ${total} alive`,
    s.playerSeenAt ? 'player in sight' : s.members.some((m) => m.lastSeen) ? 'player out of sight' : 'player never seen',
    `${s.heardShotsLast3s} shots heard`,
    `alarm ${s.alarm}`,
  ];
  if (s.alarmSwitchSteps !== null) parts.push(`switch ${s.alarmSwitchSteps} steps away`);
  parts.push(`${s.doorsWithin8} doors near`);
  return `${parts.join(', ')}.`;
}

/**
 * The request for `squad` (squadOf id). Pure: reads the world, changes nothing, draws no rng. A squad with no living
 * member (or an unknown id) gives an empty `members` list; Task 5 decides whether to send it.
 */
export function buildRequest(world: World, squad: number): DecisionRequest {
  const all = world.enemies.filter((e) => inSquads(e) && squadOf(world, e) === squad).sort((a, b) => a.id - b.id);
  const living = all.filter((e) => e.state !== 'dead');

  let seen = false;
  const members = living.map((e): MemberState => {
    const sees = canSee(world, e);
    seen ||= sees;
    const ls = e.lastSeen;
    return {
      kind: e.kind,
      health: Math.round(e.health),
      state: e.state,
      tile: pos(e.pos),
      seesPlayer: sees,
      lastSeen: ls ? pos(ls) : null,
      distanceToLastSeen: ls ? r1(Math.hypot(ls.x - e.pos.x, ls.y - e.pos.y)) : null,
    };
  });

  // Garrison-wide: `heard` is set when any enemy heard the shot, not only a member of this squad.
  let heard = 0;
  for (const s of world.playerShots) if (s.heard && world.tick - s.tick < HEARD_TICKS) heard++;

  const { width } = world.grid;
  const fronts = living.length > 0 ? switchFronts(world) : [];
  let switchSteps = Infinity;
  const doors = new Set<number>();
  for (const e of living) {
    const near = flood(world, e.pos, DOOR_STEPS, open(world));
    for (let i = 0; i < near.length; i++) if (near[i]! >= 0 && isDoor(world, i % width, Math.floor(i / width))) doors.add(i);
    if (fronts.length === 0) continue;
    const far = flood(world, e.pos, world.grid.width * world.grid.height, open(world));
    for (const f of fronts) if (far[f]! >= 0) switchSteps = Math.min(switchSteps, far[f]!);
  }

  const partnerAlive = all.length < 2 ? null : living.length === all.length;
  const state: Omit<SquadState, 'situation'> = {
    members,
    ...(seen ? { playerSeenAt: pos(world.player.pos) } : {}),
    heardShotsLast3s: heard,
    alarm: world.alarm.active ? 'on' : 'off',
    alarmSwitchSteps: Number.isFinite(switchSteps) ? switchSteps : null,
    doorsWithin8: doors.size,
    partnerAlive,
  };
  return { state: { situation: situation(state, all.length), ...state }, questions: QUESTIONS };
}
