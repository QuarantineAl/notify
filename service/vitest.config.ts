import { defineConfig } from 'vitest/config';

// unit: next to the code (*.spec.ts), no server needed (PGlite at most).
// db:   test/*.test.ts start the whole service on a real Postgres
//       (TEST_DATABASE_URL); each file creates a database of its own.
// browser: the same, with the built page (npm run build -w notify-admin) in
//       a real Chromium.
export default defineConfig({
  test: {
    // CI runners and shared machines have few cores; more workers than that
    // slow each other down until tests hit their time limit.
    maxWorkers: 2,
    setupFiles: ['test/support/no-dns.ts'],
    projects: [
      { extends: true, test: { name: 'unit', include: ['src/**/*.spec.ts'] } },
      {
        extends: true,
        test: {
          name: 'db',
          include: ['test/**/*.test.ts'],
          exclude: ['test/browser/**'],
          testTimeout: 20_000,
          hookTimeout: 30_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'browser',
          include: ['test/browser/**/*.test.ts'],
          testTimeout: 30_000,
          hookTimeout: 30_000,
          // As patient as the rest of a page test: a CI runner can be slow.
          expect: { poll: { timeout: 10_000 } },
        },
      },
    ],
  },
});
