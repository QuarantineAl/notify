import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Pace } from './pace.js';

describe('Pace', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('spreads what one app sends over time, and leaves other apps alone', async () => {
    const pace = new Pace(200);
    const done: string[] = [];
    const take = (app: string, name: string) => pace.take(app, 100).then(() => done.push(name));
    void take('wishora', 'first');
    void take('wishora', 'second');
    void take('wishora', 'third');
    void take('termini', 'other');

    await vi.advanceTimersByTimeAsync(0);
    expect(done.sort()).toEqual(['first', 'other']);
    await vi.advanceTimersByTimeAsync(500);
    expect(done).toContain('second');
    expect(done).not.toContain('third');
    await vi.advanceTimersByTimeAsync(500);
    expect(done).toContain('third');
  });

  it('saves up nothing while idle', async () => {
    const pace = new Pace(100);
    await pace.take('wishora', 100);
    await vi.advanceTimersByTimeAsync(60_000);
    await pace.take('wishora', 100);
    let second = false;
    void pace.take('wishora', 100).then(() => (second = true));
    await vi.advanceTimersByTimeAsync(900);
    expect(second).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(second).toBe(true);
  });
});
