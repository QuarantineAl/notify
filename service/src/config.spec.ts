import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

describe('loadConfig', () => {
  it('uses port 3000 when PORT is not set', () => {
    expect(loadConfig({}).port).toBe(3000);
  });

  it('reads PORT', () => {
    expect(loadConfig({ PORT: '8080' }).port).toBe(8080);
  });

  it.each(['abc', '0', '70000', '3.5'])('refuses PORT=%s', (value) => {
    expect(() => loadConfig({ PORT: value })).toThrow(/PORT/);
  });
});
