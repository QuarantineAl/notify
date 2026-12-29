import type { Logger } from '@nestjs/common';
import { errorText } from '../common/error-text.js';

// pg-boss keeps a failed job's error to itself and may try again without a
// word, so it is said here. The job still fails.
export async function orWarn(logger: Logger, what: string, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    logger.warn(`${what} failed: ${errorText(error)}`);
    throw error;
  }
}
