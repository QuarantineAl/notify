// Until when an event that is sent again still gets a push. No imports: the admin
// page uses it too, to say so before anyone presses Retry.

// After this long a push is old news, and phones would ring for it.
const PUSH_MS = 3_600_000;

// The last moment that a push of it still goes out.
export const pushEndsAt = (publishedAt: Date): number => publishedAt.getTime() + PUSH_MS;

export const isOldNews = (publishedAt: Date, now: number): boolean => now > pushEndsAt(publishedAt);
