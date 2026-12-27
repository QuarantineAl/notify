import { Global, Inject, Module, type DynamicModule, type OnApplicationShutdown } from '@nestjs/common';
import { PgBoss } from 'pg-boss';
import type { Config } from '../config.js';
import { connectionOptions } from '../db/database.js';

export const BOSS = Symbol('PgBoss');

// Queues, created at start (createQueue does nothing for one that exists).
export const FAN_OUT = 'fan-out';
export const FAN_OUT_DEAD = 'fan-out-dead';
export const RETENTION = 'retention';

class BossStopper implements OnApplicationShutdown {
  constructor(@Inject(BOSS) private readonly boss: PgBoss) {}

  async onApplicationShutdown(): Promise<void> {
    // Lets running jobs finish, within the platform's 30-second grace.
    await this.boss.stop({ graceful: true, timeout: 20_000 });
  }
}

// pg-boss in notify's own database (schema `pgboss`). The api only sends
// jobs; the worker also works them and runs pg-boss's maintenance.
@Global()
@Module({})
export class JobsModule {
  static forRoot(config: Config): DynamicModule {
    const works = config.role !== 'api';
    return {
      module: JobsModule,
      providers: [
        {
          provide: BOSS,
          useFactory: async () => {
            const options = connectionOptions(config.database);
            const boss = new PgBoss({
              host: options.host,
              port: options.port,
              database: options.database,
              user: options.user,
              password: config.database.password,
              application_name: 'notify-jobs',
              max: works ? 5 : 3,
              supervise: works,
              schedule: works,
              // Wakes the worker the moment a job is sent, instead of at its
              // next poll. Holds one direct connection: when a pooler comes
              // (design, S1), pg-boss keeps a direct one, like the streams.
              useListenNotify: works,
            });
            boss.on('error', (error) => console.error('pg-boss', error));
            await boss.start();
            await boss.createQueue(FAN_OUT_DEAD);
            await boss.createQueue(FAN_OUT, {
              retryLimit: 8,
              retryDelay: 5,
              retryBackoff: true,
              retryDelayMax: 600,
              deadLetter: FAN_OUT_DEAD,
              notify: true,
            });
            await boss.createQueue(RETENTION, { retryLimit: 3, retryDelay: 600 });
            return boss;
          },
        },
        BossStopper,
      ],
      exports: [BOSS],
    };
  }
}
