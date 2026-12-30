import { defineConfig } from 'vitest/config';

// Without a browser: what the page does in one is tested with the whole
// service, in service/test/browser/.
export default defineConfig({
  test: { include: ['src/**/*.spec.ts'], maxWorkers: 2 },
});
