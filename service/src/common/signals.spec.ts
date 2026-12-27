import { describe, expect, it } from 'vitest';
import { signalPayloads } from './signals.js';

describe('signalPayloads', () => {
  it('fits many recipients into payloads under the NOTIFY limit', () => {
    const recipients = Array.from({ length: 5_000 }, (_, i) => `3${String(i).padStart(17, '0')}`);
    const payloads = signalPayloads('wishora', '', recipients);
    expect(payloads.length).toBeGreaterThan(1);
    for (const payload of payloads) expect(Buffer.byteLength(payload)).toBeLessThan(8_000);
    expect(payloads.flatMap((payload) => JSON.parse(payload).r)).toEqual(recipients);
  });

  it('sends one payload for one recipient', () => {
    expect(signalPayloads('wishora', 't1', ['42'])).toEqual(['{"a":"wishora","t":"t1","r":["42"]}']);
  });
});
