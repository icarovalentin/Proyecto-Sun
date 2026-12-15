import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['./vitest.setup.ts'],
    environment: 'node',
    // Each real PDF case also starts a Node process with Vite and the PDF renderer.
    maxWorkers: Math.min(4, Math.max(1, availableParallelism() - 1)),
    include: ['test/**/*.test.{ts,tsx}'],
    exclude: ['test/offline-worker.test.ts'],
  },
});
