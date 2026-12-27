import { Global, Inject, Module, type DynamicModule, type OnApplicationShutdown } from '@nestjs/common';
import type { Config } from '../config.js';
import { PostgresDatabase } from './database.js';

export const DATABASE = Symbol('Database');
export const CONFIG = Symbol('Config');

class DatabaseCloser implements OnApplicationShutdown {
  constructor(@Inject(DATABASE) private readonly database: PostgresDatabase) {}

  async onApplicationShutdown(): Promise<void> {
    await this.database.close();
  }
}

// The settings and the connection pool, for every module (NEST-08: the pool
// is closed on shutdown).
@Global()
@Module({})
export class DbModule {
  static forRoot(config: Config): DynamicModule {
    return {
      module: DbModule,
      providers: [
        { provide: CONFIG, useValue: config },
        { provide: DATABASE, useFactory: () => new PostgresDatabase(config.database) },
        DatabaseCloser,
      ],
      exports: [CONFIG, DATABASE],
    };
  }
}
