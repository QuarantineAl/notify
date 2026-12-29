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
  // Missing in a job queued by version 0.2.0 or older: the bell only.
  channels?: { inApp: boolean; push: boolean; digest?: boolean };
}

export const BATCH = 1_000;
