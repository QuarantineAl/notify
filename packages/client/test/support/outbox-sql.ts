import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { notifyOutbox } from '../../src/outbox.js';

// The SQL an app's drizzle-kit would write for the outbox table, so tests
// use exactly the table apps get.
export async function outboxSql(): Promise<string[]> {
  return generateMigration(generateDrizzleJson({}), generateDrizzleJson({ notifyOutbox }));
}
