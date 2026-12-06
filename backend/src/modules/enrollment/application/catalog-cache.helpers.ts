import type { CatalogCachePort } from './ports/catalog-cache.port.js';

export async function readThroughCatalogCache<T>(
  cache: CatalogCachePort,
  key: string,
  ttlSeconds: number,
  load: () => Promise<T>,
): Promise<T> {
  try {
    const cached = await cache.get(key);
    if (cached !== null) return cached as T;
  } catch {
    // Cache failures must not prevent the source-of-truth query.
  }

  const value = await load();
  try {
    await cache.set(key, value, ttlSeconds);
  } catch {
    // Cache failures must not turn a successful database read into an error.
  }
  return value;
}

export async function invalidateCatalogCache(
  cache: CatalogCachePort,
  ...keys: string[]
): Promise<void> {
  try {
    await cache.delete(...keys);
  } catch {
    // The mutation has already committed; TTL bounds any stale cache entry.
  }
}
