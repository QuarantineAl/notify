// The job that turns one event into one notification per recipient. One job
// per event, not per person: a message to 5,000 people is one job and a few
// statements (design, pg-boss).
export interface FanOutJob {
  eventId: string;
  // Later events have higher numbers (idempotency_keys.seq).
  eventSeq: number;
  app: string;
  tenant: string;
  type: string;
  recipients: string[];
  href: string;
  params: Record<string, unknown>;
  collapseKey: string | null;
  once: boolean;
}

export const BATCH = 1_000;

// A job holds names and texts, so once done it goes after an hour (pg-boss
// would keep it for a week).
export const DONE_JOB_SECONDS = 3_600;
