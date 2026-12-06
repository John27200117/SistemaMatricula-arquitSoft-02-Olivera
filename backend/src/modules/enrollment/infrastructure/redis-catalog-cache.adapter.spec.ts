import { jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import type { RedisCacheClient } from './redis-catalog-cache.adapter.js';

const mockCreateClient = jest.fn<(options: unknown) => unknown>();
jest.unstable_mockModule('redis', () => ({ createClient: mockCreateClient }));

const {
  RedisCatalogCacheAdapter,
  createRedisCacheClient,
  redisCatalogCacheProvider,
} = await import('./redis-catalog-cache.adapter.js');

describe('RedisCatalogCacheAdapter', () => {
  let warn: jest.SpiedFunction<Logger['warn']>;
  let originalRedisUrl: string | undefined;

  function setup(initiallyReady = true) {
    let open = initiallyReady;
    let ready = initiallyReady;
    let errorListener: ((error: Error) => void) | undefined;

    const client: jest.Mocked<RedisCacheClient> = {
      get isOpen() { return open; },
      get isReady() { return ready; },
      connect: jest.fn<() => Promise<unknown>>().mockResolvedValue(undefined),
      get: jest.fn<(key: string) => Promise<string | null>>().mockResolvedValue(null),
      set: jest.fn<(key: string, value: string, options: { EX: number }) => Promise<unknown>>()
        .mockResolvedValue('OK'),
      del: jest.fn<(keys: string[]) => Promise<number>>().mockResolvedValue(1),
      destroy: jest.fn<() => void>(),
      on: jest.fn<RedisCacheClient['on']>().mockImplementation((event, listener) => {
        if (event === 'error') errorListener = listener;
        return undefined;
      }),
    };

    return {
      client,
      adapter: new RedisCatalogCacheAdapter(client),
      setOpen: (value: boolean) => { open = value; },
      setReady: (value: boolean) => { ready = value; },
      emitError: () => errorListener?.(new Error('private Redis error detail')),
    };
  }

  beforeEach(() => {
    originalRedisUrl = process.env.REDIS_URL;
    delete process.env.REDIS_URL;
    mockCreateClient.mockReset();
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    if (originalRedisUrl === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = originalRedisUrl;
    warn.mockRestore();
  });

  it('creates the node-redis client from a trimmed REDIS_URL and configures bounded reconnects', () => {
    const { client } = setup(false);
    process.env.REDIS_URL = ' redis://127.0.0.1:6379 ';
    mockCreateClient.mockReturnValue(client);

    expect(createRedisCacheClient()).toBe(client);
    expect(mockCreateClient).toHaveBeenCalledTimes(1);
    const options = mockCreateClient.mock.calls[0]?.[0] as {
      url: string;
      socket: { connectTimeout: number; reconnectStrategy: (retries: number) => number };
    };
    expect(options.url).toBe('redis://127.0.0.1:6379');
    expect(options.socket.connectTimeout).toBe(1_000);
    expect(options.socket.reconnectStrategy(1)).toBe(250);
    expect(options.socket.reconnectStrategy(20)).toBe(2_000);
  });

  it('disables Redis when REDIS_URL is empty or whitespace', () => {
    process.env.REDIS_URL = '   ';
    expect(createRedisCacheClient()).toBeNull();
    expect(redisCatalogCacheProvider.useFactory()).toBeNull();
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it('disables Redis when REDIS_URL is absent', () => {
    delete process.env.REDIS_URL;
    expect(createRedisCacheClient()).toBeNull();
    expect(redisCatalogCacheProvider.useFactory()).toBeNull();
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it('remains fully disabled when no Redis client was configured', async () => {
    const adapter = new RedisCatalogCacheAdapter(null);
    adapter.onModuleInit();
    adapter.onModuleDestroy();
    await expect(adapter.get('catalog:key')).resolves.toBeNull();
    await expect(adapter.set('catalog:key', 'value', 300)).resolves.toBeUndefined();
    await expect(adapter.delete('catalog:key')).resolves.toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it('falls back to a disabled cache if client construction rejects its configuration', () => {
    mockCreateClient.mockImplementation(() => { throw new Error('invalid URL'); });
    expect(createRedisCacheClient('redis://invalid')).toBeNull();
  });

  it('connects during module initialization when the client is not open', async () => {
    const { client, adapter } = setup(false);
    adapter.onModuleInit();
    expect(client.on).toHaveBeenCalledWith('error', expect.any(Function));
    expect(client.connect).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(warn).not.toHaveBeenCalled();
  });

  it('does not reconnect an already open client during initialization', () => {
    const { client, adapter } = setup(true);
    adapter.onModuleInit();
    expect(client.on).toHaveBeenCalledWith('error', expect.any(Function));
    expect(client.connect).not.toHaveBeenCalled();
  });

  it('handles a rejected connection and logs a generic warning once', async () => {
    const { client, adapter } = setup(false);
    client.connect.mockRejectedValue(new Error('private connection detail'));

    adapter.onModuleInit();
    await Promise.resolve();
    await Promise.resolve();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      'Redis cache unavailable; catalog reads will use PostgreSQL.',
    );
    expect(warn.mock.calls.flat().join(' ')).not.toContain('private connection detail');
  });

  it('handles repeated Redis error events without logging repeatedly', () => {
    const { adapter, emitError } = setup(true);
    adapter.onModuleInit();
    emitError();
    emitError();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('reads and deserializes an existing key', async () => {
    const { client, adapter } = setup(true);
    client.get.mockResolvedValue('{"items":[1,2]}');

    await expect(adapter.get('catalog:key')).resolves.toEqual({ items: [1, 2] });
    expect(client.get).toHaveBeenCalledWith('catalog:key');
  });

  it('returns null for a missing key and for invalid JSON is surfaced to the caller', async () => {
    const { client, adapter } = setup(true);
    await expect(adapter.get('catalog:missing')).resolves.toBeNull();

    client.get.mockResolvedValue('{bad json');
    await expect(adapter.get('catalog:corrupt')).rejects.toThrow(SyntaxError);
  });

  it('writes serialized values with the requested TTL', async () => {
    const { client, adapter } = setup(true);
    await adapter.set('catalog:key', { value: 1 }, 300);
    expect(client.set).toHaveBeenCalledWith('catalog:key', '{"value":1}', { EX: 300 });
  });

  it('propagates write errors so the application read-through helper can fall back', async () => {
    const { client, adapter } = setup(true);
    client.set.mockRejectedValue(new Error('Redis write failed'));
    await expect(adapter.set('catalog:key', 'value', 300)).rejects.toThrow('Redis write failed');
  });

  it('deletes requested keys and skips an empty deletion list', async () => {
    const { client, adapter } = setup(true);
    await adapter.delete('catalog:one', 'catalog:two');
    await adapter.delete();
    expect(client.del).toHaveBeenCalledTimes(1);
    expect(client.del).toHaveBeenCalledWith(['catalog:one', 'catalog:two']);
  });

  it('propagates deletion errors and safely skips operations while disconnected', async () => {
    const connected = setup(true);
    connected.client.del.mockRejectedValue(new Error('Redis delete failed'));
    await expect(connected.adapter.delete('catalog:key')).rejects.toThrow('Redis delete failed');

    const disconnected = setup(false);
    await expect(disconnected.adapter.get('catalog:key')).resolves.toBeNull();
    await expect(disconnected.adapter.set('catalog:key', 'value', 300)).resolves.toBeUndefined();
    await expect(disconnected.adapter.delete('catalog:key')).resolves.toBeUndefined();
    expect(disconnected.client.get).not.toHaveBeenCalled();
    expect(disconnected.client.set).not.toHaveBeenCalled();
    expect(disconnected.client.del).not.toHaveBeenCalled();
  });

  it('destroys an open client when the module closes and leaves a closed client alone', () => {
    const open = setup(true);
    open.adapter.onModuleDestroy();
    expect(open.client.destroy).toHaveBeenCalledTimes(1);

    const closed = setup(false);
    closed.adapter.onModuleDestroy();
    expect(closed.client.destroy).not.toHaveBeenCalled();
  });

  it('can serve cache reads again once the underlying client becomes ready', async () => {
    const { client, adapter, setReady } = setup(false);
    await expect(adapter.get('catalog:key')).resolves.toBeNull();

    setReady(true);
    client.get.mockResolvedValue('{"recovered":true}');
    await expect(adapter.get('catalog:key')).resolves.toEqual({ recovered: true });
  });
});
