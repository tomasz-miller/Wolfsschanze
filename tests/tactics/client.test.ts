import { describe, expect, it } from 'vitest';
import { HttpStatusError, httpClient } from '../../src/tactics/client';
import { buildRequest } from '../../src/tactics/state';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';

interface Seen {
  url: string;
  init: RequestInit & { targetAddressSpace?: string };
}

function fakeFetch(status: number, body: unknown) {
  const seen: Seen[] = [];
  const fn = (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    seen.push({ url: String(url), init: init ?? {} });
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
  return { fn: fn as typeof fetch, seen };
}

describe('httpClient (Task 5)', () => {
  it('posts the request to the loopback server', async () => {
    const f = fakeFetch(200, { answers: {} });
    const c = httpClient('http://127.0.0.1:8765', f.fn);
    const w = createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT);
    const req = buildRequest(w, 0);
    const ctl = new AbortController();
    expect(await c.decide(req, ctl.signal)).toEqual({ answers: {} });
    const s = f.seen[0]!;
    expect(s.url).toBe('http://127.0.0.1:8765/v1/systemone');
    expect(s.init.method).toBe('POST');
    expect(s.init.mode).toBe('cors');
    expect(s.init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(s.init.targetAddressSpace).toBe('loopback');
    expect(s.init.signal).toBe(ctl.signal);
    expect(JSON.parse(s.init.body as string)).toEqual(req);
  });

  it('a non-ok status throws HttpStatusError', async () => {
    const c = httpClient('http://127.0.0.1:8765', fakeFetch(500, { error: 'x' }).fn);
    const req = buildRequest(createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT), 0);
    const err = await c.decide(req, new AbortController().signal).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpStatusError);
    expect((err as HttpStatusError).status).toBe(500);
  });

  it('a body that is not JSON resolves to null, not a network error', async () => {
    const text = ((): Promise<Response> => Promise.resolve(new Response('<html>', { status: 200 }))) as typeof fetch;
    const req = buildRequest(createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT), 0);
    expect(await httpClient('http://h:1', text).decide(req, new AbortController().signal)).toBeNull();
  });

  it('health is true only for ok with ok: true', async () => {
    const good = fakeFetch(200, { ok: true });
    expect(await httpClient('http://h:1', good.fn).health()).toBe(true);
    expect(good.seen[0]!.url).toBe('http://h:1/health');
    expect(good.seen[0]!.init.targetAddressSpace).toBe('loopback');
    expect(good.seen[0]!.init.mode).toBe('cors');
    const ctl = new AbortController();
    await httpClient('http://h:1', good.fn).health(ctl.signal);
    expect(good.seen[1]!.init.signal).toBe(ctl.signal);
    expect(await httpClient('http://h:1', fakeFetch(200, { ok: false }).fn).health()).toBe(false);
    expect(await httpClient('http://h:1', fakeFetch(503, { ok: true }).fn).health()).toBe(false);
    const bad = ((): Promise<Response> => Promise.resolve(new Response('not json', { status: 200 }))) as typeof fetch;
    expect(await httpClient('http://h:1', bad).health()).toBe(false);
  });

  it('a missing navigator reads as an unknown permission', async () => {
    expect(await httpClient('http://h:1', fakeFetch(200, {}).fn).permission!()).toBe('unknown');
  });
});

describe('httpClient.log (AI-PROMPT Task 3)', () => {
  const msg = { v: 1, type: 'decision', session: 'abc-1', squad: 3 };
  /** The server's answer to a logged message: 204, no body. */
  function noContent() {
    const seen: Seen[] = [];
    const fn = (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
      seen.push({ url: String(url), init: init ?? {} });
      return Promise.resolve(new Response(null, { status: 204 }));
    };
    return { fn: fn as typeof fetch, seen };
  }

  it('posts the message as JSON to /v1/log on the loopback server', async () => {
    const f = noContent();
    const ctl = new AbortController();
    await expect(httpClient('http://127.0.0.1:8765', f.fn).log(msg, ctl.signal)).resolves.toBeUndefined();
    const s = f.seen[0]!;
    expect(s.url).toBe('http://127.0.0.1:8765/v1/log');
    expect(s.init.method).toBe('POST');
    expect(s.init.mode).toBe('cors');
    expect(s.init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(s.init.targetAddressSpace).toBe('loopback');
    expect(s.init.signal).toBe(ctl.signal);
    expect(JSON.parse(s.init.body as string)).toEqual(msg);
  });

  it('sends no signal when none is given', async () => {
    const f = noContent();
    await httpClient('http://h:1', f.fn).log(msg);
    expect(f.seen[0]!.init.signal).toBeUndefined();
  });

  it('a non-ok status rejects with HttpStatusError', async () => {
    for (const status of [400, 500, 507]) {
      const err = await httpClient('http://h:1', fakeFetch(status, { error: 'x' }).fn)
        .log(msg)
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpStatusError);
      expect((err as HttpStatusError).status).toBe(status);
    }
  });

  it('a network failure rejects', async () => {
    const down = ((): Promise<Response> => Promise.reject(new TypeError('Failed to fetch'))) as typeof fetch;
    await expect(httpClient('http://h:1', down).log(msg)).rejects.toBeInstanceOf(TypeError);
  });
});
