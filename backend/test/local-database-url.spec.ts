import {
  assertMatriculaDevUrl,
  assertMatriculaTestShadowUrl,
  assertMatriculaTestUrl,
  resolvePrismaConfigDatabaseUrl,
  resolvePrismaServiceDatabaseUrl,
} from '../src/shared/infrastructure/local-database-url.js';

describe('assertMatriculaDevUrl', () => {
  it.each([
    'postgresql://local_user:fake_password@localhost:5433/matricula_dev?schema=public',
    'postgres://local_user:fake_password@127.0.0.1:5433/matricula_dev',
  ])('accepts the allowed local target %s', (url) => {
    expect(assertMatriculaDevUrl(url, 'DATABASE_URL')).toBe(url);
  });

  it.each([
    'postgresql://local_user:fake_password@localhost:5433/matricula_test',
    'postgresql://local_user:fake_password@localhost:5432/matricula_dev',
    'postgresql://local_user:fake_password@db.example.test:5433/matricula_dev',
    'postgresql://local_user:fake_password@project.supabase.co:5432/postgres',
    'postgresql://local_user:fake_password@localhost:5433/matricula_dev?host=db.example.test',
    'postgresql://local_user:fake_password@localhost:5433/matricula_dev?hostaddr=203.0.113.10',
    'postgresql://local_user:fake_password@localhost:5433/matricula_dev?port=5432',
    'postgresql://local_user:fake_password@localhost:5433/matricula_dev?dbname=matricula_test',
    'postgresql://local_user:fake_password@localhost:5433/matricula_dev?database=matricula_test',
    'postgresql://local_user:fake_password@localhost:5433/matricula_dev?service=remote',
    'https://localhost:5433/matricula_dev',
  ])('rejects a non-approved target %s without echoing it', (url) => {
    let validationError: Error | undefined;
    try {
      assertMatriculaDevUrl(url, 'DIRECT_URL');
    } catch (error) {
      validationError = error as Error;
    }

    expect(validationError).toBeInstanceOf(Error);
    expect(validationError?.message).not.toContain('fake_password');
    expect(validationError?.message).not.toContain(url);
  });

  it('rejects missing or malformed values without exposing input', () => {
    expect(() => assertMatriculaDevUrl(undefined, 'DATABASE_URL')).toThrow(
      /DATABASE_URL is required/,
    );

    expect(() =>
      assertMatriculaDevUrl('not-a-url-with-secret', 'DIRECT_URL'),
    ).toThrow(/DIRECT_URL is not a valid PostgreSQL URL/);
  });

  it('allows Prisma Client generation without a database URL', () => {
    expect(resolvePrismaConfigDatabaseUrl('generate', undefined)).toBe('');
    expect(resolvePrismaConfigDatabaseUrl('format', undefined)).toBe('');
  });

  it('requires the approved local target for Prisma database commands', () => {
    const localUrl = 'postgresql://local_user:fake_password@localhost:5433/matricula_dev';
    expect(resolvePrismaConfigDatabaseUrl('migrate', localUrl)).toBe(localUrl);
    expect(() => resolvePrismaConfigDatabaseUrl('db', undefined)).toThrow(
      /DIRECT_URL is required/,
    );
    expect(() =>
      resolvePrismaConfigDatabaseUrl(
        'migrate',
        'postgresql://user:fake_password@project.supabase.co:5432/postgres',
      ),
    ).toThrow(/DIRECT_URL must target matricula_dev/);
  });
});

describe('assertMatriculaTestUrl', () => {
  it.each([
    'postgresql://local_user:fake_password@localhost:5433/matricula_test_clean?schema=public',
    'postgres://local_user:fake_password@127.0.0.1:5433/matricula_test_clean',
  ])('accepts the isolated test database %s', (url) => {
    expect(assertMatriculaTestUrl(url)).toBe(url);
  });

  it.each([
    'postgresql://local_user:fake_password@localhost:5433/matricula_dev',
    'postgresql://local_user:fake_password@localhost:5433/matricula_test_clean_shadow',
    'postgresql://local_user:fake_password@localhost:5432/matricula_test_clean',
    'postgresql://local_user:fake_password@db.example.test:5433/matricula_test_clean',
    'postgresql://local_user:fake_password@localhost:5433/matricula_test_clean?host=db.example.test',
    'postgresql://local_user:fake_password@localhost:5433/matricula_test_clean?hostaddr=203.0.113.10',
    'postgresql://local_user:fake_password@localhost:5433/matricula_test_clean?port=5432',
    'postgresql://local_user:fake_password@localhost:5433/matricula_test_clean?dbname=matricula_dev',
    'postgresql://local_user:fake_password@localhost:5433/matricula_test_clean?service=remote',
    'postgresql://local_user:fake_password@localhost:5433/matricula_test_clean?target_session_attrs=read-write',
    'postgresql://local_user:fake_password@localhost:5433/matricula_test_clean?load_balance_hosts=any',
    'https://localhost:5433/matricula_test_clean',
  ])('rejects a non-approved test target %s without echoing it', (url) => {
    let validationError: Error | undefined;
    try {
      assertMatriculaTestUrl(url);
    } catch (error) {
      validationError = error as Error;
    }

    expect(validationError).toBeInstanceOf(Error);
    expect(validationError?.message).not.toContain('fake_password');
    expect(validationError?.message).not.toContain(url);
  });

  it('accepts only the dedicated local test shadow database', () => {
    const shadowUrl = 'postgresql://local_user:fake_password@localhost:5433/matricula_test_clean_shadow?schema=public';
    expect(assertMatriculaTestShadowUrl(shadowUrl)).toBe(shadowUrl);
    expect(() => assertMatriculaTestShadowUrl(
      'postgresql://local_user:fake_password@localhost:5433/matricula_test_clean',
    )).toThrow(/MATRICULA_TEST_SHADOW_DATABASE_URL must target matricula_test_clean_shadow/);
  });

  it('rejects missing or malformed test URLs without exposing input', () => {
    expect(() => assertMatriculaTestUrl(undefined)).toThrow(
      /MATRICULA_TEST_DATABASE_URL is required/,
    );
    expect(() => assertMatriculaTestUrl('not-a-test-url-with-secret')).toThrow(
      /MATRICULA_TEST_DATABASE_URL is not a valid PostgreSQL URL/,
    );
  });
});

describe('resolvePrismaServiceDatabaseUrl', () => {
  const devUrl = 'postgresql://local_user:fake_password@localhost:5433/matricula_dev';
  const testUrl = 'postgresql://local_user:fake_password@localhost:5433/matricula_test_clean';

  it('selects only the test URL in test mode, even when DATABASE_URL points to development', () => {
    expect(resolvePrismaServiceDatabaseUrl({
      NODE_ENV: 'test',
      DATABASE_URL: devUrl,
      MATRICULA_TEST_DATABASE_URL: testUrl,
    })).toBe(testUrl);
  });

  it('does not fall back to DATABASE_URL when the test URL is missing', () => {
    expect(() => resolvePrismaServiceDatabaseUrl({
      NODE_ENV: 'test',
      DATABASE_URL: devUrl,
    })).toThrow(/MATRICULA_TEST_DATABASE_URL is required/);
  });

  it('keeps development restricted to matricula_dev', () => {
    expect(resolvePrismaServiceDatabaseUrl({
      NODE_ENV: 'development',
      DATABASE_URL: devUrl,
      MATRICULA_TEST_DATABASE_URL: testUrl,
    })).toBe(devUrl);
    expect(() => resolvePrismaServiceDatabaseUrl({
      NODE_ENV: 'development',
      DATABASE_URL: testUrl,
    })).toThrow(/DATABASE_URL must target matricula_dev/);
  });

  it('preserves the configured remote URL in production', () => {
    const projectRef = 'abcdefghijklmnopqrst';
    const productionUrl = `postgresql://user:fake_password@db.${projectRef}.supabase.co:5432/postgres?sslmode=verify-full`;
    expect(resolvePrismaServiceDatabaseUrl({
      NODE_ENV: 'production',
      DATABASE_URL: productionUrl,
      SUPABASE_DEMO_PROJECT_REF: projectRef,
    })).toBe(productionUrl);
  });

  it.each([
    'postgresql://user:fake_password@localhost:5433/matricula_dev?sslmode=verify-full',
    'postgresql://user:fake_password@127.0.0.1:5433/matricula_test_clean?sslmode=verify-full',
    'postgresql://user:fake_password@db.zzzzzzzzzzzzzzzzzzzz.supabase.co:5432/postgres?sslmode=verify-full',
    'postgresql://user:fake_password@db.abcdefghijklmnopqrst.supabase.co:5432/postgres',
  ])('rejects an unsafe production DATABASE_URL without exposing it', (url) => {
    const error = (() => {
      try {
        resolvePrismaServiceDatabaseUrl({
          NODE_ENV: 'production',
          DATABASE_URL: url,
          SUPABASE_DEMO_PROJECT_REF: 'abcdefghijklmnopqrst',
        });
      } catch (caught) {
        return caught as Error;
      }
      return undefined;
    })();

    expect(error).toBeInstanceOf(Error);
    expect(error?.message).not.toContain(url);
    expect(error?.message).not.toContain('fake_password');
  });

  it('requires the explicit demo project ref in production', () => {
    expect(() => resolvePrismaServiceDatabaseUrl({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:fake_password@db.abcdefghijklmnopqrst.supabase.co:5432/postgres?sslmode=verify-full',
    })).toThrow(/SUPABASE_DEMO_PROJECT_REF/);
  });
});
