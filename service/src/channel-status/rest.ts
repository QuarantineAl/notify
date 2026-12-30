// How long an account that fails is left alone at most. A push is short: its
// last try comes only 155 to 310 seconds after its first (the queue's retries
// in jobs.module.ts), and one of its tries must come after the rest, also when
// another push has just renewed it.
export const MAIL_REST_SECONDS = 15 * 60;
export const PUSH_REST_SECONDS = 60;

// Why a job was not even tried. pg-boss tries it again later.
export class AccountResting extends Error {
  constructor(accountId: string, code: string) {
    super(`Account ${accountId} rests after ${code}`);
    this.name = 'AccountResting';
  }
}
