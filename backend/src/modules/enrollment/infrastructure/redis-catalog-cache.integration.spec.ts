import { randomUUID } from 'node:crypto';
import { createClient } from 'redis';
import { RedisCatalogCacheAdapter } from './redis-catalog-cache.adapter.js';
import type { RedisCacheClient } from './redis-catalog-cache.adapter.js';

describe('Redis catalog cache (local integration)', () => {
  const test = process.env.RUN_REDIS_INTEGRATION === '1' ? it : it.skip;

  test('writes, reads, expires, and deletes an isolated temporary key', async () => {
    const client = createClient({
      url: 'redis://127.0.0.1:6379',
      socket: { connectTimeout: 1_000, reconnectStrategy: false },
    });
    const key = `test:systema-matricula:catalog:${randomUUID()}`;
    try {
      await client.connect();
      const ttlClient = client as unknown as RedisCacheClient;
      const readyAdapter = new RedisCatalogCacheAdapter(ttlClient);
      await readyAdapter.set(key, { value: 'integration' }, 1);
      await expect(readyAdapter.get(key)).resolves.toEqual({ value: 'integration' });
      expect(await client.ttl(key)).toBeGreaterThan(0);
      await new Promise((resolve) => setTimeout(resolve, 1_100));
      await expect(readyAdapter.get(key)).resolves.toBeNull();
      await readyAdapter.delete(key);
    } finally {
      if (client.isReady) await client.del(key);
      if (client.isOpen) client.destroy();
    }
  }, 10_000);
});
