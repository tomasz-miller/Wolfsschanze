import type { World } from '../sim/types';
import { TEXT } from './text';

/** `m:ss`, seconds floored; negative or non-finite input gives `0:00`. */
export function formatTime(sec: number): string {
  const s = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The summary screen rows: Time, Kills x/y, Secrets x/y (no points). */
export function summaryRows(stats: World['stats'], timeSec: number): { label: string; value: string }[] {
  return [
    { label: TEXT.time, value: formatTime(timeSec) },
    { label: TEXT.kills, value: `${stats.kills}/${stats.enemies}` },
    { label: TEXT.secrets, value: `${stats.secrets}/${stats.secretsTotal}` },
  ];
}
