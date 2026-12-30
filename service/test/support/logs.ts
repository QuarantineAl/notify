import { inspect } from 'node:util';
import { Logger } from '@nestjs/common';
import { vi } from 'vitest';

// Everything any logger is asked to write, whatever its level.
export function captureLogs(): () => string {
  const levels = ['log', 'warn', 'error', 'debug', 'verbose', 'fatal'] as const;
  const spies = levels.map((level) => vi.spyOn(Logger.prototype, level).mockImplementation(() => {}));
  // Not JSON: that leaves out an error's message, stack and cause.
  const all = { depth: null, maxArrayLength: null, maxStringLength: null, breakLength: Infinity };
  return () =>
    inspect(
      spies.map((spy) => spy.mock.calls),
      all,
    );
}
