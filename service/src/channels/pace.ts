// Keeps what this process sends under a provider's limit, per app: Expo
// counts per project. With more than one worker, divide the limit by them.
export class Pace {
  // When each app may send again.
  private readonly free = new Map<string, number>();

  constructor(private readonly perSecond: number) {}

  async take(app: string, count: number): Promise<void> {
    const now = Date.now();
    const start = Math.max(now, this.free.get(app) ?? 0);
    this.free.set(app, start + (count / this.perSecond) * 1000);
    if (start > now) await new Promise((resolve) => setTimeout(resolve, start - now));
  }
}
