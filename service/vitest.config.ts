import { defineConfig } from 'vitest/config';

// unit: next to the code (*.spec.ts), no server needed (PGlite at most).
// db:   test/*.test.ts start the whole service on a real Postgres
//       (TEST_DATABASE_URL); each file creates a database of its own.
export default defineConfig({
  test: {
    // CI runners and shared machines have few cores; more workers than that
    // slow each other down until tests hit their time limit.
    maxWorkers: 2,
    projects: [
      { extends: true, test: { name: 'unit', include: ['src/**/*.spec.ts'] } },
      { extends: true, test: { name: 'db', include: ['test/**/*.test.ts'], testTimeout: 20_000, hookTimeout: 30_000 } },
    ],
  },
});
