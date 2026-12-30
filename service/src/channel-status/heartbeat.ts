import { Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { AccountStatus } from './account-status.service.js';
import { WorkerStatus } from './worker-status.service.js';

const EVERY_MS = 60_000;

// Tells the admin page that the worker is there, and which secrets it can't
// open (ROLE worker or all).
@Injectable()
export class Heartbeat implements OnApplicationBootstrap, OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;
  private last: Promise<void> = Promise.resolve();

  constructor(
    private readonly worker: WorkerStatus,
    private readonly accounts: AccountStatus,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const beat = () => (this.last = this.beat());
    this.timer = setInterval(() => void beat(), EVERY_MS).unref();
    await beat();
  }

  // It never fails: both log what goes wrong.
  private async beat(): Promise<void> {
    await this.worker.beat();
    await this.accounts.checkSecrets();
  }

  // Waits for one that is being written, before the database closes.
  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.last;
  }
}
