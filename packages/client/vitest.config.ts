import { defineConfig } from 'vitest/config';

// unit: next to the code, no server. db: the relay on a real Postgres
// (TEST_DATABASE_URL), where two relays can race.
export default defineConfig({
  test: {
    maxWorkers: 2,
    projects: [
      { extends: true, test: { name: 'unit', include: ['src/**/*.spec.ts'] } },
      { extends: true, test: { name: 'db', include: ['test/**/*.test.ts'], testTimeout: 20_000 } },
    ],
  },
});
