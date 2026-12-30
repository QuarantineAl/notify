// When the worker counts as gone. No imports: the admin page uses it too.

// It says every minute that it is there.
const GONE_MS = 5 * 60_000;

export const isGone = (seenAt: Date | null, now: Date): boolean =>
  !seenAt || now.getTime() - seenAt.getTime() > GONE_MS;
