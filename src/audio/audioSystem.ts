import type { Vec2 } from '../core/math';
import type { SimEvent, World } from '../sim/types';
import { RECIPES, type SfxId } from './sfx';

export type { SfxId } from './sfx';

export interface AudioSink {
  play(id: SfxId, gain: number, pan: number): void;
  loop(id: 'siren', on: boolean): void;
  setVolume(v: number): void;
  /** Creates/resumes the AudioContext; must be called from a user gesture. */
  unlock(): void;
}

/** Distance the player travels per footstep, in tiles. */
export const STEP_DISTANCE = 0.55;
const TELEPORT_JUMP = 1;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Distance attenuation: 1 at the listener, falling off with distance (tiles). */
export function distanceGain(d: number): number {
  return 1 / (1 + 0.15 * d);
}

/** Stereo pan in [-1, 1]; the right vector (-sin a, cos a) is screen right (+y when facing east). */
export function panFor(listener: Vec2, angle: number, src: Vec2): number {
  const dx = src.x - listener.x;
  const dy = src.y - listener.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return 0;
  return clamp((dx * -Math.sin(angle) + dy * Math.cos(angle)) / d, -1, 1);
}

function playAt(sink: AudioSink, world: World, id: SfxId, at: Vec2): void {
  const p = world.player;
  const d = Math.hypot(at.x - p.pos.x, at.y - p.pos.y);
  sink.play(id, distanceGain(d), panFor(p.pos, p.angle, at));
}

/** Pure mapping from sim events to sink calls. */
export function routeEvents(events: SimEvent[], world: World, sink: AudioSink): void {
  const player = world.player.pos;
  const enemyPos = (id: number): Vec2 => world.enemies.find((e) => e.id === id)?.pos ?? player;
  for (const e of events) {
    switch (e.t) {
      case 'shot': {
        if (e.by === 'player') {
          playAt(sink, world, e.weapon, e.pos);
        } else {
          const kind = world.enemies.find((en) => en.id === e.by)?.kind;
          playAt(sink, world, kind === 'soldier' || kind === 'boss' ? 'enemyRifle' : 'enemyPistol', e.pos);
        }
        break;
      }
      case 'hit':
        if (e.target === 'player') playAt(sink, world, 'hurt', player);
        break;
      case 'door':
        playAt(sink, world, e.open ? 'doorOpen' : 'doorClose', { x: e.x + 0.5, y: e.y + 0.5 });
        break;
      case 'locked':
      case 'exitLocked':
        playAt(sink, world, 'locked', player);
        break;
      case 'pushwall':
        playAt(sink, world, 'pushwall', { x: e.x + 0.5, y: e.y + 0.5 });
        break;
      case 'pickup':
        playAt(sink, world, 'pickup', player);
        break;
      case 'alert':
        playAt(sink, world, 'alert', enemyPos(e.enemy));
        break;
      case 'death':
        playAt(sink, world, 'death', enemyPos(e.enemy));
        break;
      case 'bark':
        playAt(sink, world, 'bark', enemyPos(e.enemy));
        break;
      case 'alarm':
        sink.loop('siren', true);
        break;
      case 'levelComplete':
        playAt(sink, world, 'elevator', player);
        break;
      case 'playerDied':
        playAt(sink, world, 'death', player);
        break;
      default:
        break; // lampBroken, bossDown: silent
    }
  }
}

/** Player footsteps from distance travelled; the simulation is not involved. */
export function createFootsteps(): { update(world: World, sink: AudioSink): void; reset(): void } {
  let last: Vec2 | null = null;
  let acc = 0;
  return {
    update(world, sink) {
      const pos = world.player.pos;
      if (last) {
        const d = Math.hypot(pos.x - last.x, pos.y - last.y);
        if (d > TELEPORT_JUMP) {
          acc = 0;
        } else {
          acc += d;
          while (acc >= STEP_DISTANCE) {
            acc -= STEP_DISTANCE;
            sink.play('step', 1, 0);
          }
        }
      }
      last = { x: pos.x, y: pos.y };
    },
    reset() {
      last = null;
      acc = 0;
    },
  };
}

const SIREN_LEVEL = 0.18;

/** Web Audio sink. No AudioContext exists until unlock() (a user gesture). */
export function createWebAudioSink(): AudioSink {
  let ctx: AudioContext | null = null;
  let sfxBus: GainNode | null = null;
  let master: GainNode | null = null;
  let volume = 0.8;
  let wantSiren = false;
  let siren: { gain: GainNode; stop(): void } | null = null;

  function startSiren(c: AudioContext, bus: AudioNode): void {
    const osc = c.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 650;
    const lfo = c.createOscillator();
    lfo.type = 'triangle';
    lfo.frequency.value = 0.6;
    const depth = c.createGain();
    depth.gain.value = 200;
    lfo.connect(depth).connect(osc.frequency);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.0001, c.currentTime);
    gain.gain.linearRampToValueAtTime(SIREN_LEVEL, c.currentTime + 0.2);
    osc.connect(lp).connect(gain).connect(bus);
    osc.start();
    lfo.start();
    siren = {
      gain,
      stop() {
        const t = c.currentTime;
        gain.gain.cancelScheduledValues(t);
        gain.gain.setValueAtTime(gain.gain.value, t);
        gain.gain.linearRampToValueAtTime(0.0001, t + 0.15);
        osc.stop(t + 0.2);
        lfo.stop(t + 0.2);
      },
    };
  }

  function syncSiren(): void {
    if (!ctx || !sfxBus) return;
    if (wantSiren && !siren) startSiren(ctx, sfxBus);
    else if (!wantSiren && siren) {
      siren.stop();
      siren = null;
    }
  }

  return {
    unlock() {
      if (typeof AudioContext === 'undefined') return;
      if (!ctx) {
        try {
          ctx = new AudioContext();
        } catch {
          return;
        }
        master = ctx.createGain();
        master.gain.value = volume;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -10;
        comp.ratio.value = 6;
        sfxBus = ctx.createGain();
        sfxBus.connect(master).connect(comp).connect(ctx.destination);
        syncSiren();
      }
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    },
    play(id, gain, pan) {
      if (!ctx || !sfxBus || gain <= 0) return;
      const voice = ctx.createGain();
      voice.gain.value = clamp(gain, 0, 1);
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -1, 1);
      voice.connect(panner).connect(sfxBus);
      RECIPES[id](ctx, voice, ctx.currentTime);
    },
    loop(_id, on) {
      wantSiren = on;
      syncSiren();
    },
    setVolume(v) {
      volume = clamp(v, 0, 1);
      if (master) master.gain.value = volume;
    },
  };
}
