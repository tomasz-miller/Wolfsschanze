import { describe, expect, it } from 'vitest';
import { telemetrySessionId } from '../../src/tactics/telemetry';

/** The server's session check (tools/tactics-server/server.py, `/v1/log`). */
const SERVER_SESSION = /^[A-Za-z0-9-]{1,64}$/;

describe('telemetrySessionId (AI-PROMPT final review)', () => {
  it('uses crypto.randomUUID when it is a function', () => {
    let filled = 0;
    const id = telemetrySessionId({
      randomUUID: () => '0b5c6f3e-1d2a-4c3b-9e8f-7a6b5c4d3e2f',
      getRandomValues: <T extends Uint8Array>(a: T): T => {
        filled++;
        return a;
      },
    });
    expect(id).toBe('0b5c6f3e-1d2a-4c3b-9e8f-7a6b5c4d3e2f');
    expect(filled).toBe(0);
    expect(id).toMatch(SERVER_SESSION);
  });

  it('without randomUUID (an insecure origin) gives 32 hex chars from getRandomValues', () => {
    const id = telemetrySessionId({
      getRandomValues: <T extends Uint8Array>(a: T): T => {
        a.forEach((_, i) => (a[i] = i * 17 + 1));
        return a;
      },
    });
    expect(id).toBe(Array.from({ length: 16 }, (_, i) => ((i * 17 + 1) & 255).toString(16).padStart(2, '0')).join(''));
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(id).toMatch(SERVER_SESSION);
  });

  it('randomUUID present but not a function falls back too', () => {
    const id = telemetrySessionId({
      randomUUID: undefined,
      getRandomValues: <T extends Uint8Array>(a: T): T => a,
    });
    expect(id).toBe('0'.repeat(32));
  });

  it('the default argument works in this runtime and matches the server', () => {
    expect(telemetrySessionId()).toMatch(SERVER_SESSION);
  });
});
