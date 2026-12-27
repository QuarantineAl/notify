// The job that turns one event into one notification per recipient. One job
// per event, not per person: a message to 5,000 people is one job and a few
// statements (design, pg-boss).
export interface FanOutJob {
  eventId: string;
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
