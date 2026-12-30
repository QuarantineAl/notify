import type { Channel, Counts, Outcome } from '../admin/admin.contract.js';

// The status of a push or an email that nobody has sent yet. It can have
// failed already and be tried again.
export const WAITING = 'pending';

// What the other statuses mean on the page. A push is sent once Google or Apple
// took it (`delivered`). One that only Expo took (`sent`) is unanswered, for
// good if no receipt ever comes. An email is sent once the mail server took it.
export const MEANING: Record<Channel, Record<string, keyof Counts>> = {
  push: { delivered: 'sent', failed: 'failed', skipped: 'skipped', sent: 'unanswered' },
  email: { sent: 'sent', failed: 'failed', skipped: 'skipped' },
};

export const outcomeOf = (channel: Channel, status: string): Outcome =>
  status === WAITING ? 'waiting' : MEANING[channel][status]!;
