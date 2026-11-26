import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    // Values used when the environment (CI) or .env doesn't provide them.
    env: {
      NODE_ENV: 'test',
      QUEUE_PREFIX: 'devtrack-test',
      BETTER_AUTH_URL: 'http://localhost:3002',
      WEB_ORIGIN: 'http://localhost:3000',
      GITHUB_WEBHOOK_SECRET: 'e2e-webhook-secret',
      THROTTLE_LIMIT: '10000',
    },
  },
});
