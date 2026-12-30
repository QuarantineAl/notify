import { DrizzleQueryError } from 'drizzle-orm';
import { NotifyError } from '../common/notify-error.js';

export interface Refusal {
  code: string;
  message: string;
  // The field of the body it is about.
  path?: string;
}

// Turns a rule that the database keeps into a refusal, by the rule's name.
// The database decides, so two admins at once can't both get the same name.
export async function refusing<T>(refusals: Record<string, Refusal>, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    // Drizzle's error names the query; the database's own is its cause.
    const cause = error instanceof DrizzleQueryError ? error.cause : undefined;
    const constraint = cause && 'constraint' in cause ? cause.constraint : undefined;
    const refusal = typeof constraint === 'string' ? refusals[constraint] : undefined;
    if (!refusal) throw error;
    const { code, message, path } = refusal;
    throw new NotifyError('invalid', code, message, path ? [{ path, message }] : []);
  }
}
