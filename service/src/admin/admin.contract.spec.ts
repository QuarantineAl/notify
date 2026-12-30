import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The page takes its types and sentences from these files. It can't compile
// the service's code, so they must not bring any along, not even a type.
describe('what the page shares with the service', () => {
  it.each([
    ['./admin.contract.ts', ['zod']],
    ['../common/failures.ts', []],
    ['../common/retry.ts', []],
    ['../common/worker-gone.ts', []],
  ])('%s imports only %j', (file, allowed) => {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    const imported = [...source.matchAll(/\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);
    expect(imported).toEqual(allowed);
  });
});
