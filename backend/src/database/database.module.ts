import { HttpException, Injectable, Module, ServiceUnavailableException } from '@nestjs/common';
import type { OnApplicationShutdown } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import { createDataSource } from './data-source.js';

@Injectable()
export class ApplicationDatabase implements OnApplicationShutdown {
  private source?: Promise<DataSource>;

  private connect() {
    return this.source ??= Promise.resolve().then(() => createDataSource({
      ...process.env, DATABASE_URL: process.env.RUNTIME_DATABASE_URL || process.env.DATABASE_URL,
    }).initialize()).catch((error: unknown) => {
      this.source = undefined;
      throw error;
    });
  }

  async run<T>(operation: (db: EntityManager) => Promise<T>): Promise<T> {
    try {
      return await (await this.connect()).transaction(operation);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Database operation unavailable.');
    }
  }

  async onApplicationShutdown() {
    const source = await this.source?.catch(() => undefined);
    if (source?.isInitialized) await source.destroy();
  }
}

@Module({ providers: [ApplicationDatabase], exports: [ApplicationDatabase] })
export class DatabaseModule {}
