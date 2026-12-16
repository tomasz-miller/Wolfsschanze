import { describe, expect, it } from 'vitest';
import { squadOf } from '../../src/sim/ai/tactics';
import { PROMPTS } from '../../src/tactics/prompts';
import { type DecisionRequest, buildRequest } from '../../src/tactics/state';
import { BENCH_WORLDS, env, nodeFs } from './benchWorlds';

/**
 * The v2 bench fixtures (AI-PROMPT final review): the same three game requests as tools/tactics-server/fixtures/, asked
 * with PROMPTS.v2, in tools/tactics-server/fixtures-v2/. Each file must equal what buildRequest gives today;
 * `WRITE_FIXTURES=1 npx vitest run tests/tactics/benchFixturesV2.test.ts` rewrites them.
 */

const FIXTURES_V1 = new URL('../../tools/tactics-server/fixtures/', import.meta.url);
const FIXTURES_V2 = new URL('../../tools/tactics-server/fixtures-v2/', import.meta.url);

const text = (r: DecisionRequest): string => `${JSON.stringify(r, null, 2)}\n`;

describe('v2 benchmark fixtures (AI-PROMPT final review)', () => {
  for (const [name, build] of BENCH_WORLDS) {
    it(`${name}: the request asked with PROMPTS.v2`, async () => {
      const fs = await nodeFs();
      const { world, asker } = build();
      const req = buildRequest(world, squadOf(world, asker), PROMPTS.v2);
      const file = new URL(name, FIXTURES_V2);
      if (env.WRITE_FIXTURES === '1') {
        fs.mkdirSync(FIXTURES_V2, { recursive: true });
        fs.writeFileSync(file, text(req));
      }
      expect(fs.existsSync(file), `${name} is missing: run with WRITE_FIXTURES=1`).toBe(true);
      expect(fs.readFileSync(file, 'utf8')).toBe(text(req));
    });

    it(`${name}: the shared world still gives the committed v1 fixture, so v1 and v2 time the same situations`, async () => {
      const fs = await nodeFs();
      const { world, asker } = build();
      expect(fs.readFileSync(new URL(name, FIXTURES_V1), 'utf8')).toBe(text(buildRequest(world, squadOf(world, asker))));
    });
  }

  it('v2 fixtures differ from v1 (another prompt text), so the bench really times v2', async () => {
    const fs = await nodeFs();
    for (const [name] of BENCH_WORLDS) {
      expect(fs.readFileSync(new URL(name, FIXTURES_V2), 'utf8')).not.toBe(fs.readFileSync(new URL(name, FIXTURES_V1), 'utf8'));
    }
  });
});
