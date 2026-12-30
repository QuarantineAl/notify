import { DrizzleQueryError } from 'drizzle-orm';

// An error as it may go in a log. Drizzle puts a failed query's values in
// its message, and those can be addresses or names.
export function errorText(error: unknown, detail: 'message' | 'stack' = 'message'): string {
  if (error instanceof DrizzleQueryError) return `Failed query: ${error.query}: ${errorText(error.cause, detail)}`;
  if (!(error instanceof Error)) return String(error);
  // A name with several addresses, none of which answered: Node leaves the
  // message empty and keeps one error for each.
  if (error instanceof AggregateError && !error.message) {
    return error.errors.map((one) => errorText(one, detail)).join(', ');
  }
  return (detail === 'stack' && error.stack) || error.message;
}
