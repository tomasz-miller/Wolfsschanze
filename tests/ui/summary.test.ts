import { describe, expect, it } from 'vitest';
import { formatTime, summaryRows } from '../../src/ui/summary';

describe('summary', () => {
  it('formatTime', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(75.4)).toBe('1:15');
    expect(formatTime(59.99)).toBe('0:59');
    expect(formatTime(3600)).toBe('60:00');
    expect(formatTime(-5)).toBe('0:00');
    expect(formatTime(Number.NaN)).toBe('0:00');
    expect(formatTime(Number.POSITIVE_INFINITY)).toBe('0:00');
  });

  it('summaryRows', () => {
    expect(summaryRows({ kills: 3, enemies: 7, secrets: 1, secretsTotal: 2 }, 75.4)).toEqual([
      { label: 'Time', value: '1:15' },
      { label: 'Kills', value: '3/7' },
      { label: 'Secrets', value: '1/2' },
    ]);
  });
});
