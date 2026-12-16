import type { DecisionRequest } from './state';

export type TacticsStatus = 'off' | 'checking' | 'connected' | 'noServer' | 'denied';
export type LoopbackPermission = 'granted' | 'denied' | 'prompt' | 'unknown';

export interface TacticsClient {
  /** True when the decision server answers its health check; `signal` aborts the check. */
  health(signal?: AbortSignal): Promise<boolean>;
  /**
   * The server's raw JSON answer (null for a body that is not JSON). Rejects with HttpStatusError on a non-ok status,
   * otherwise only on a network failure or an abort.
   */
  decide(req: DecisionRequest, signal: AbortSignal): Promise<unknown>;
  /**
   * Posts one dev telemetry message to the server's run log. Resolves when the server accepted it; rejects with
   * HttpStatusError on a non-ok status (400 invalid, 507 log full, ...), otherwise on a network failure or an abort.
   * Sent with `keepalive`, so a POST made while the page unloads still goes out.
   */
  log(msg: object, signal?: AbortSignal): Promise<void>;
  /** The browser's loopback-network permission, if the client can tell. */
  permission?(): Promise<LoopbackPermission>;
}

/** The server answered, but with a non-ok HTTP status: not a network failure. */
export class HttpStatusError extends Error {
  constructor(readonly status: number) {
    super(`decision server answered HTTP ${status}`);
    this.name = 'HttpStatusError';
  }
}

/** Local Network Access (Chrome): the DOM lib may not know `targetAddressSpace` yet. */
type LoopbackInit = RequestInit & { targetAddressSpace?: 'loopback' | 'local' | 'public' };

/**
 * The decision server over HTTP. `fetchFn` is resolved lazily, so importing this module touches no network or global.
 * Every request names the loopback address space, so a page served over HTTPS may reach the HTTP server on 127.0.0.1.
 */
export function httpClient(
  base = 'http://127.0.0.1:8765',
  fetchFn: typeof fetch = (input, init) => globalThis.fetch(input, init),
): TacticsClient {
  const call = (path: string, init: LoopbackInit): Promise<Response> =>
    fetchFn(`${base}${path}`, { mode: 'cors', targetAddressSpace: 'loopback', ...init } as RequestInit);
  return {
    async health(signal) {
      try {
        const res = await call('/health', { method: 'GET', ...(signal ? { signal } : {}) });
        if (!res.ok) return false;
        const body: unknown = await res.json();
        return typeof body === 'object' && body !== null && (body as { ok?: unknown }).ok === true;
      } catch {
        return false;
      }
    },
    async decide(req, signal) {
      const res = await call('/v1/systemone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req),
        signal,
      });
      if (!res.ok) throw new HttpStatusError(res.status);
      // A failed body read (network, abort) still rejects; a body that is not JSON is an unparsable answer, not a
      // network failure, so it resolves to null and the advisor drops it.
      const text = await res.text();
      try {
        return JSON.parse(text) as unknown;
      } catch {
        return null;
      }
    },
    async log(msg, signal) {
      const res = await call('/v1/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(msg),
        // The run sent on pagehide (a reload mid-level) must outlive the page. Keepalive bodies share a 64 KiB budget.
        keepalive: true,
        ...(signal ? { signal } : {}),
      });
      if (!res.ok) throw new HttpStatusError(res.status);
    },
    async permission() {
      if (typeof navigator === 'undefined' || typeof navigator.permissions?.query !== 'function') return 'unknown';
      try {
        const s = await navigator.permissions.query({ name: 'loopback-network' as PermissionName });
        return s.state;
      } catch {
        return 'unknown';
      }
    },
  };
}
