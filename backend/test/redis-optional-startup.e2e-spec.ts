import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { RedisCatalogCacheAdapter } from '../src/modules/enrollment/infrastructure/redis-catalog-cache.adapter.js';
import { PrismaService } from '../src/shared/infrastructure/prisma.service.js';

describe('application module startup without Redis', () => {
  const original = {
    nodeEnv: process.env.NODE_ENV,
    redisUrl: process.env.REDIS_URL,
    testDatabaseUrl: process.env.MATRICULA_TEST_DATABASE_URL,
    supabaseUrl: process.env.SUPABASE_URL,
    supabaseKey: process.env.SUPABASE_PUBLISHABLE_KEY,
  };

  afterAll(() => {
    if (original.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = original.nodeEnv;
    if (original.redisUrl === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = original.redisUrl;
    if (original.testDatabaseUrl === undefined) delete process.env.MATRICULA_TEST_DATABASE_URL;
    else process.env.MATRICULA_TEST_DATABASE_URL = original.testDatabaseUrl;
    if (original.supabaseUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = original.supabaseUrl;
    if (original.supabaseKey === undefined) delete process.env.SUPABASE_PUBLISHABLE_KEY;
    else process.env.SUPABASE_PUBLISHABLE_KEY = original.supabaseKey;
  });

  it('initializes the Nest module graph with a disabled cache and no service connections', async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.REDIS_URL;
    delete process.env.MATRICULA_TEST_DATABASE_URL;
    process.env.SUPABASE_URL = 'https://auth-project.example.test';
    process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test_key';

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    try {
      const app = moduleRef.createNestApplication();
      await app.init();
      const cache = app.get(RedisCatalogCacheAdapter);
      await expect(cache.get('catalog:key')).resolves.toBeNull();
      await app.close();
    } finally {
      await moduleRef.close();
    }
  });
});
