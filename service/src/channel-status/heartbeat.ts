import { Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ChannelStatus } from './channel-status.service.js';

const EVERY_MS = 60_000;

// Tells the admin page that the worker is there (ROLE worker or all).
@Injectable()
export class Heartbeat implements OnApplicationBootstrap, OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;
  private last: Promise<void> = Promise.resolve();

  constructor(private readonly status: ChannelStatus) {}

  async onApplicationBootstrap(): Promise<void> {
    // It never fails: beat() logs what goes wrong.
    const beat = () => (this.last = this.status.beat());
    this.timer = setInterval(() => void beat(), EVERY_MS).unref();
    await beat();
  }

  // Waits for one that is being written, before the database closes.
  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.last;
  }
}
