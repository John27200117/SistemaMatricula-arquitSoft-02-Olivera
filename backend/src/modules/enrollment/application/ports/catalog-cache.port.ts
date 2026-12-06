export const CATALOG_CACHE = Symbol('CATALOG_CACHE');

/** Best-effort cache port. PostgreSQL remains the source of truth. */
export interface CatalogCachePort {
  get(key: string): Promise<unknown | null>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
  delete(...keys: string[]): Promise<void>;
}
