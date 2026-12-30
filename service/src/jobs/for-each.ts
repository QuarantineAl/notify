import type { Logger } from '@nestjs/common';
import { orWarn } from './or-warn.js';

// One that fails doesn't stop the others, but the job still fails at the end.
export async function forEach<T>(
  logger: Logger,
  items: readonly T[],
  what: (item: T) => string,
  work: (item: T) => Promise<void>,
): Promise<void> {
  let failed = 0;
  for (const item of items) await orWarn(logger, what(item), () => work(item)).catch(() => failed++);
  if (failed) throw new Error(`${failed} of ${items.length} failed`);
}
