import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { createClient } from 'redis';
import { CATALOG_CACHE } from '../application/ports/catalog-cache.port.js';
import type { CatalogCachePort } from '../application/ports/catalog-cache.port.js';

export const REDIS_CACHE_CLIENT = Symbol('REDIS_CACHE_CLIENT');

export interface RedisCacheClient {
  readonly isOpen: boolean;
  readonly isReady: boolean;
  connect(): Promise<unknown>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, options: { EX: number }): Promise<unknown>;
  del(keys: string[]): Promise<number>;
  destroy(): void;
  on(event: 'error', listener: (error: Error) => void): unknown;
}

export function createRedisCacheClient(
  redisUrl = process.env.REDIS_URL?.trim(),
): RedisCacheClient | null {
  if (!redisUrl) return null;
  try {
    const client = createClient({
      url: redisUrl,
      socket: {
        connectTimeout: 1_000,
        reconnectStrategy: (retries: number) => Math.min(retries * 250, 2_000),
      },
    });
    return client as unknown as RedisCacheClient;
  } catch {
    // Invalid optional Redis configuration must not prevent PostgreSQL startup.
    return null;
  }
}

@Injectable()
export class RedisCatalogCacheAdapter
  implements CatalogCachePort, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(RedisCatalogCacheAdapter.name);
  private loggedUnavailable = false;

  constructor(
    @Inject(REDIS_CACHE_CLIENT)
    private readonly client: RedisCacheClient | null,
  ) {}

  onModuleInit(): void {
    if (!this.client) return;
    this.client.on('error', () => this.logUnavailable());
    if (!this.client.isOpen) {
      void this.client.connect().catch(() => this.logUnavailable());
    }
  }

  onModuleDestroy(): void {
    if (this.client?.isOpen) this.client.destroy();
  }

  async get(key: string): Promise<unknown | null> {
    if (!this.client?.isReady) return null;
    const raw = await this.client.get(key);
    if (raw === null) return null;
    return JSON.parse(raw) as unknown;
  }

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    if (!this.client?.isReady) return;
    await this.client.set(key, JSON.stringify(value), { EX: ttlSeconds });
  }

  async delete(...keys: string[]): Promise<void> {
    if (!this.client?.isReady || keys.length === 0) return;
    await this.client.del(keys);
  }

  private logUnavailable(): void {
    if (this.loggedUnavailable) return;
    this.loggedUnavailable = true;
    this.logger.warn('Redis cache unavailable; catalog reads will use PostgreSQL.');
  }
}

export const redisCatalogCacheProvider = {
  provide: REDIS_CACHE_CLIENT,
  useFactory: (): RedisCacheClient | null => createRedisCacheClient(),
};

export const catalogCacheProvider = {
  provide: CATALOG_CACHE,
  useExisting: RedisCatalogCacheAdapter,
};
