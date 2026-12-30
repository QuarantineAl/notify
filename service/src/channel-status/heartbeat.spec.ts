import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChannelStatus } from './channel-status.service.js';
import { Heartbeat } from './heartbeat.js';

describe('Heartbeat', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('beats at the start and every minute, until the worker stops', async () => {
    const beat = vi.fn(async () => {});
    const heartbeat = new Heartbeat({ beat } as unknown as ChannelStatus);
    await heartbeat.onApplicationBootstrap();
    expect(beat).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(beat).toHaveBeenCalledTimes(3);

    await heartbeat.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(beat).toHaveBeenCalledTimes(3);
  });
});
