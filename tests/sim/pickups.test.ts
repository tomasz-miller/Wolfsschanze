import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import type { LevelObject, PickupKind } from '../../src/level/types';
import { updatePickups } from '../../src/sim/pickups';
import { AMMO_MAX, ENEMY_AMMO_DROP } from '../../src/sim/tuning';
import type { Command, Loadout, SimEvent, World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../src/sim/world';

const CORRIDOR = ['##########', '#........#', '##########'];

/** Player at (1.5, 1.5) facing east. */
function mk(objects: LevelObject[] = [], loadout: Partial<Loadout> = {}): World {
  return createWorld(
    parseLevel({ id: 't', name: 'T', grid: CORRIDOR, objects, player: { x: 1, y: 1, facing: 'E' } }),
    1,
    { ...DEFAULT_LOADOUT, ...loadout },
  );
}

/** A pickup `dx` tiles east of the player centre. */
const at = (kind: PickupKind, dx = 0): LevelObject => ({ type: 'pickup', kind, x: 1.5 + dx, y: 1.5 });

function run(w: World, cmd: Command = IDLE, n = 1): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    step(w, cmd);
    out.push(...takeEvents(w));
  }
  return out;
}

const pickupEvents = (ev: SimEvent[]) => ev.filter((e) => e.t === 'pickup');

describe('pickups', () => {
  it('medkit heals and caps at 100', () => {
    const w = mk([at('medkit')], { health: 50 });
    expect(pickupEvents(run(w))).toEqual([{ t: 'pickup', kind: 'medkit' }]);
    expect(w.player.health).toBe(75);
    expect(w.pickups[0]!.taken).toBe(true);

    const capped = mk([at('medkit')], { health: 90 });
    run(capped);
    expect(capped.player.health).toBe(100);
  });

  it('ration heals 10 and caps at 100', () => {
    const w = mk([at('ration')], { health: 50 });
    run(w);
    expect(w.player.health).toBe(60);
    const capped = mk([at('ration')], { health: 95 });
    run(capped);
    expect(capped.player.health).toBe(100);
  });

  it('medkit ignored at full health', () => {
    const w = mk([at('medkit'), at('ration')], { health: 100 });
    expect(pickupEvents(run(w, IDLE, 3))).toEqual([]);
    expect(w.pickups.every((p) => !p.taken)).toBe(true);
    expect(w.player.health).toBe(100);
  });

  it('level ammo pickup gives 8, capped at AMMO_MAX', () => {
    const w = mk([at('ammo')], { ammo: 10 });
    expect(pickupEvents(run(w))).toEqual([{ t: 'pickup', kind: 'ammo' }]);
    expect(w.player.ammo).toBe(18);
    const capped = mk([at('ammo')], { ammo: AMMO_MAX - 3 });
    run(capped);
    expect(capped.player.ammo).toBe(AMMO_MAX);
  });

  it('ammo drop uses its amount', () => {
    const w = mk([], { ammo: 10 });
    w.pickups.push({ kind: 'ammo', pos: { x: 1.5, y: 1.5 }, taken: false, amount: ENEMY_AMMO_DROP });
    run(w);
    expect(w.player.ammo).toBe(10 + ENEMY_AMMO_DROP);
    expect(w.pickups[0]!.taken).toBe(true);
  });

  it('ammo ignored at AMMO_MAX', () => {
    const w = mk([at('ammo')], { ammo: AMMO_MAX });
    expect(pickupEvents(run(w, IDLE, 3))).toEqual([]);
    expect(w.pickups[0]!.taken).toBe(false);
    expect(w.player.ammo).toBe(AMMO_MAX);
  });

  it('weapon pickup selects weapon', () => {
    const w = mk([at('lmg')], { ammo: 5 });
    expect(pickupEvents(run(w))).toEqual([{ t: 'pickup', kind: 'lmg' }]);
    expect(w.player.weapons).toContain('lmg');
    expect(w.player.current).toBe('lmg');
    expect(w.player.ammo).toBe(15);

    const hmg = mk([at('hmg')], { ammo: AMMO_MAX - 4 });
    run(hmg);
    expect(hmg.player.current).toBe('hmg');
    expect(hmg.player.ammo).toBe(AMMO_MAX);
  });

  it('new weapon is selected from the knife after the pool ran dry', () => {
    const w = mk([at('hmg')], { ammo: 0, current: 'knife' });
    run(w);
    expect(w.player.current).toBe('hmg');
    expect(w.player.ammo).toBe(10);
  });

  it('weapon pickup drops a buffered single-shot press, like any weapon switch', () => {
    const w = mk([at('lmg')]);
    w.player.firePending = true;
    w.player.cooldown = 0.2;
    run(w);
    expect(w.player.current).toBe('lmg');
    expect(w.player.firePending).toBe(false);
  });

  it('owned weapon gives ammo only', () => {
    const w = mk([at('lmg')], { ammo: 20, weapons: ['knife', 'pistol', 'lmg'], current: 'pistol' });
    expect(pickupEvents(run(w))).toEqual([{ t: 'pickup', kind: 'lmg' }]);
    expect(w.player.ammo).toBe(30);
    expect(w.player.current).toBe('pistol');
    expect(w.player.weapons).toEqual(['knife', 'pistol', 'lmg']);
  });

  it('owned weapon is not taken at AMMO_MAX', () => {
    const w = mk([at('hmg')], { ammo: AMMO_MAX, weapons: ['knife', 'pistol', 'hmg'], current: 'pistol' });
    expect(pickupEvents(run(w, IDLE, 3))).toEqual([]);
    expect(w.pickups[0]!.taken).toBe(false);
    expect(w.player.current).toBe('pistol');
  });

  it('new weapon is taken even at AMMO_MAX', () => {
    const w = mk([at('lmg')], { ammo: AMMO_MAX });
    run(w);
    expect(w.pickups[0]!.taken).toBe(true);
    expect(w.player.weapons).toContain('lmg');
    expect(w.player.current).toBe('lmg');
    expect(w.player.ammo).toBe(AMMO_MAX);
  });

  it('weapons stay in slot order whatever order they are picked up in', () => {
    const w = mk([at('hmg'), at('lmg', 0.3)]);
    run(w);
    expect(w.player.weapons).toEqual(['knife', 'pistol', 'lmg', 'hmg']);
  });

  it('key pickup sets key', () => {
    const w = mk([at('brassKey')]);
    expect(pickupEvents(run(w))).toEqual([{ t: 'pickup', kind: 'brassKey' }]);
    expect(w.player.keys).toEqual({ brass: true, iron: false });

    const iron = mk([at('ironKey')]);
    run(iron);
    expect(iron.player.keys).toEqual({ brass: false, iron: true });
  });

  it('reaches 0.5 tiles from the player centre', () => {
    const w = mk([at('brassKey', 0.5), at('ironKey', 0.55)]);
    run(w);
    expect(w.pickups.map((p) => p.taken)).toEqual([true, false]);
  });

  it('runs after movement: walking into reach takes the pickup in the same tick', () => {
    // The player moves PLAYER_SPEED * DT = 0.05 tiles per tick: 0.53 away before the move, 0.48 after it.
    const w = mk([at('medkit', 0.53)], { health: 50 });
    const ev = run(w, { ...IDLE, forward: 1 });
    expect(pickupEvents(ev)).toHaveLength(1);
    expect(w.player.health).toBe(75);
  });

  it('a pickup is taken once', () => {
    const w = mk([at('medkit')], { health: 10 });
    expect(pickupEvents(run(w, IDLE, 5))).toHaveLength(1);
    expect(w.player.health).toBe(35);
  });

  it('no pickups while dead', () => {
    const w = mk([at('medkit'), at('brassKey')], { health: 50 });
    w.status = 'dead';
    updatePickups(w);
    run(w);
    expect(w.pickups.every((p) => !p.taken)).toBe(true);
    expect(w.events).toEqual([]);
    expect(w.player.keys.brass).toBe(false);
  });
});
