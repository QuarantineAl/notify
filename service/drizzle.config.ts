import { defineConfig } from 'drizzle-kit';

// `npm run db:generate` writes a migration from src/db/schema.ts. Migrations
// run when the service starts (src/db/database.ts); a released one is never
// edited.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
});
