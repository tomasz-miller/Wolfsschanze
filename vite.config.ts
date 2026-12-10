import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  // e2e/*.spec.ts are Playwright tests (`npm run test:e2e`), not Vitest ones.
  test: { exclude: [...configDefaults.exclude, 'e2e/**'] },
});
