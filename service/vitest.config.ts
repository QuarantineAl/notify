import { defineConfig } from 'vitest/config';

// Unit tests sit next to the code as *.spec.ts; tests that start the whole
// app sit in test/ as *.test.ts.
export default defineConfig({
  test: {
    include: ['src/**/*.spec.ts', 'test/**/*.test.ts'],
    // CI runners and shared machines have few cores; more workers than that
    // slow each other down until tests hit their time limit.
    maxWorkers: 2,
  },
});
