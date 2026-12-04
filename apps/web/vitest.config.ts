import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['./vitest.setup.ts'],
    environment: 'jsdom',
    poolOptions: {
      threads: {
        singleThread: true,
      },
    },
    include: ['test/**/*.test.{ts,tsx}'],
    exclude: ['test/offline-worker.test.ts'],
  },
});
