import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
    testTimeout: 10_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.d.ts', 'src/**/*.test.ts'],
      reporter: ['text', 'lcov', 'html'],
      // Enforced by `npm run test:coverage`; keep at or above the measured baseline.
      thresholds: {
        branches: 89,
        functions: 94,
        lines: 95,
        statements: 95,
      },
    },
  },
});
