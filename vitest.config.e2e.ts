import { defineConfig } from 'vitest/config';

// End-to-end tests start a real PostgreSQL in Docker (Testcontainers), so
// they need Docker running and get generous timeouts. The global setup starts
// one container and migrates a template database; each spec file clones it.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    globalSetup: ['./test/support/global-setup.ts'],
    hookTimeout: 120_000,
    testTimeout: 30_000,
    fileParallelism: false,
  },
});
