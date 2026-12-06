import { TLSSocket } from 'node:tls';
import {
  EXPECTED_DEMO_PROJECT_REF,
  EXPECTED_LOCAL_MIGRATIONS,
  ProductionPreflightDiagnostic,
  countLocalMigrations,
  diagnoseMigrationInventory,
  formatMigrationInventoryIssue,
  hasExpectedLocalMigrationInventory,
  listLocalMigrationDirectories,
  diagnoseProductionDatabaseUrls,
  formatProductionUrlDiagnostics,
  formatPreflightDiagnostic,
  inspectProductionDatabase,
  resolveProductionPreflightUrl,
  type ReadOnlyPostgresClient,
} from './production-postgres-preflight.js';

const databaseUrl = `postgresql://postgres:fake-password@db.${EXPECTED_DEMO_PROJECT_REF}.supabase.co:5432/postgres?sslmode=verify-full`;
const validEnvironment = {
  DIRECT_URL: databaseUrl,
  DATABASE_URL: databaseUrl,
  SUPABASE_DEMO_PROJECT_REF: EXPECTED_DEMO_PROJECT_REF,
};

interface FakeClient extends ReadOnlyPostgresClient {
  queries: string[];
  connected: boolean;
  ended: boolean;
}

function createTlsSocket(authorized = true, authorizationError?: Error): TLSSocket {
  const socket = Object.create(TLSSocket.prototype) as TLSSocket;
  Object.defineProperty(socket, 'authorized', { value: authorized });
  Object.defineProperty(socket, 'authorizationError', { value: authorizationError });
  return socket;
}

function createClient(rows: Record<string, unknown>[][] = []): FakeClient {
  const queries: string[] = [];
  let queryIndex = 0;
  const client: FakeClient = {
    queries,
    connected: false,
    ended: false,
    connection: { stream: createTlsSocket() },
    async connect() {
      client.connected = true;
    },
    async query(sql: string) {
      queries.push(sql);
      return { rows: rows[queryIndex++] ?? [] };
    },
    async end() {
      client.ended = true;
    },
  };
  return client;
}

async function captureDiagnostic(promise: Promise<unknown>): Promise<ProductionPreflightDiagnostic> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ProductionPreflightDiagnostic);
    return error as ProductionPreflightDiagnostic;
  }
  throw new Error('Expected preflight diagnostic was not raised.');
}

describe('production PostgreSQL preflight', () => {
  it('finds the exact thirteen migration directories in the expected order', () => {
    expect(countLocalMigrations()).toBe(13);
    expect(listLocalMigrationDirectories()).toEqual(EXPECTED_LOCAL_MIGRATIONS);
    expect(hasExpectedLocalMigrationInventory(listLocalMigrationDirectories())).toBe(true);
  });

  it('reports the first missing migration and position', () => {
    const actual = [...EXPECTED_LOCAL_MIGRATIONS];
    const missingName = actual.splice(5, 1)[0]!;
    const issue = diagnoseMigrationInventory(actual);
    expect(issue).toEqual({ kind: 'missing', position: 6, expected: missingName });
    expect(formatMigrationInventoryIssue(issue!)).toContain('position 6');
    expect(hasExpectedLocalMigrationInventory(actual)).toBe(false);
  });

  it('reports an additional migration after the expected inventory', () => {
    const extraName = '20261207120000_unexpected';
    const issue = diagnoseMigrationInventory([...EXPECTED_LOCAL_MIGRATIONS, extraName]);
    expect(issue).toEqual({ kind: 'extra', position: 14, found: extraName });
    expect(formatMigrationInventoryIssue(issue!)).toContain('position 14');
  });

  it('reports a renamed migration at its first incorrect position', () => {
    const renamed: string[] = [...EXPECTED_LOCAL_MIGRATIONS];
    renamed[6] = '20261203120000_renamed';
    const issue = diagnoseMigrationInventory(renamed);
    expect(issue).toEqual({
      kind: 'renamed', position: 7,
      expected: EXPECTED_LOCAL_MIGRATIONS[6], found: '20261203120000_renamed',
    });
    expect(formatMigrationInventoryIssue(issue!)).toContain('position 7');
  });

  it('reports the first position of an out-of-order migration pair', () => {
    const reordered = [...EXPECTED_LOCAL_MIGRATIONS];
    [reordered[2], reordered[3]] = [reordered[3]!, reordered[2]!];
    const issue = diagnoseMigrationInventory(reordered);
    expect(issue).toEqual({
      kind: 'out-of-order', position: 3,
      expected: EXPECTED_LOCAL_MIGRATIONS[2], found: EXPECTED_LOCAL_MIGRATIONS[3],
    });
    expect(formatMigrationInventoryIssue(issue!)).toContain('position 3');
    expect(hasExpectedLocalMigrationInventory(reordered)).toBe(false);
  });

  it('accepts only the authorized project reference and validates DIRECT_URL', () => {
    expect(resolveProductionPreflightUrl(validEnvironment)).toBe(databaseUrl);
  });

  it('diagnoses DIRECT_URL and DATABASE_URL independently for direct and session-pooler targets', () => {
    const diagnostics = diagnoseProductionDatabaseUrls({
      ...validEnvironment,
      DATABASE_URL: `postgresql://postgres.${EXPECTED_DEMO_PROJECT_REF}:fake-password@aws-0-us-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full`,
    });

    expect(diagnostics.allUrlsPass).toBe(true);
    expect(diagnostics.directUrl).toMatchObject({
      directHostMatchesProject: true,
      portAllowed: true,
      databaseIsPostgres: true,
      sslmodeIsVerifyFull: true,
      validatorAccepts: true,
      allConditionsPass: true,
    });
    expect(diagnostics.databaseUrl).toMatchObject({
      sessionPoolerHostAllowed: true,
      sessionPoolerUsernameMatchesProject: true,
      portAllowed: true,
      validatorAccepts: true,
      allConditionsPass: true,
    });
  });

  it('identifies a DIRECT_URL failure while independently accepting DATABASE_URL', () => {
    const diagnostics = diagnoseProductionDatabaseUrls({
      ...validEnvironment,
      DIRECT_URL: databaseUrl.replace('sslmode=verify-full', 'sslmode=require'),
    });

    expect(diagnostics.directUrl.sslmodeOccursOnce).toBe(true);
    expect(diagnostics.directUrl.sslmodeIsVerifyFull).toBe(false);
    expect(diagnostics.directUrl.validatorAccepts).toBe(false);
    expect(diagnostics.databaseUrl.allConditionsPass).toBe(true);
    expect(diagnostics.allUrlsPass).toBe(false);
  });

  it('reports an invalid configured project ref without exposing its contents', () => {
    const canaryRef = 'CANARY_PROJECT_REFERENCE';
    const diagnostics = diagnoseProductionDatabaseUrls({
      ...validEnvironment,
      SUPABASE_DEMO_PROJECT_REF: canaryRef,
    });
    const output = formatProductionUrlDiagnostics(diagnostics);

    expect(diagnostics.configuredProjectRefMatchesAuthorized).toBe(false);
    expect(diagnostics.directUrl.projectRefFormatValid).toBe(false);
    expect(diagnostics.databaseUrl.projectRefMatchesAuthorized).toBe(false);
    expect(diagnostics.allUrlsPass).toBe(false);
    expect(output).not.toContain(canaryRef);
  });

  it('reports boolean-only URL diagnostics and never includes URL or credential data', () => {
    const urlWithCanaries =
      `postgresql://canary-user:CANARY_PASSWORD@db.${EXPECTED_DEMO_PROJECT_REF}.supabase.co:5432/postgres?sslmode=verify-full&unexpected=CANARY_PARAMETER#CANARY_FRAGMENT`;
    const output = formatProductionUrlDiagnostics(diagnoseProductionDatabaseUrls({
      DIRECT_URL: urlWithCanaries,
      DATABASE_URL: urlWithCanaries,
      SUPABASE_DEMO_PROJECT_REF: EXPECTED_DEMO_PROJECT_REF,
    }));

    expect(output).not.toContain(urlWithCanaries);
    expect(output).not.toMatch(/canary-user|CANARY_PASSWORD|CANARY_PARAMETER|CANARY_FRAGMENT|supabase\.co/i);
    expect(output.split('\n').every((line) => /^[A-Z0-9_.]+=(true|false)$/i.test(line))).toBe(true);
  });

  it('does not connect when either production URL fails validation', async () => {
    const client = createClient();

    await expect(inspectProductionDatabase(client, {
      ...validEnvironment,
      DATABASE_URL: databaseUrl.replace('/postgres?', '/other?'),
    })).rejects.toMatchObject({ phase: 'configuration validation' });

    expect(client.connected).toBe(false);
    expect(client.queries).toHaveLength(0);
    expect(client.ended).toBe(false);
  });

  it('rejects a missing or different project reference before connecting', async () => {
    const client = createClient();

    await expect(inspectProductionDatabase(client, {
      ...validEnvironment,
      SUPABASE_DEMO_PROJECT_REF: 'differentprojectref123',
    })).rejects.toThrow(/does not match/);

    expect(client.connected).toBe(false);
    expect(client.queries).toHaveLength(0);
  });

  it.each([
    'postgresql://postgres:fake-password@localhost:5433/matricula_dev?sslmode=verify-full',
    `postgresql://postgres:fake-password@db.${EXPECTED_DEMO_PROJECT_REF}.supabase.co:5432/matricula_test_clean?sslmode=verify-full`,
    `postgresql://postgres:fake-password@db.${EXPECTED_DEMO_PROJECT_REF}.supabase.co:5432/postgres`,
  ])('rejects non-authorized targets without connecting', async (DIRECT_URL) => {
    const client = createClient();

    await expect(inspectProductionDatabase(client, {
      ...validEnvironment,
      DIRECT_URL,
    })).rejects.toThrow();

    expect(client.connected).toBe(false);
  });

  it('runs only SELECT queries and returns the verified identity and public tables', async () => {
    const client = createClient([
      [{ database: 'postgres', user: 'postgres', version: 'PostgreSQL 16', schema: 'public', ssl: true }],
      [{ name: '_prisma_migrations' }, { name: 'student' }],
    ]);

    const result = await inspectProductionDatabase(client, validEnvironment);

    expect(client.queries).toHaveLength(2);
    expect(client.queries.every((query) => /^\s*SELECT\b/i.test(query))).toBe(true);
    expect(result.identity).toMatchObject({ database: 'postgres', schema: 'public', ssl: true });
    expect(result.checks).toEqual({
      databaseMatches: true,
      schemaMatches: true,
      clientUsesTls: true,
      caAndHostnameVerified: true,
      postgresReportsTls: true,
      configuredProjectRefMatches: true,
    });
    expect(result.tables).toEqual(['_prisma_migrations', 'student']);
    expect(client.ended).toBe(true);
  });

  it.each([
    { database: 'other', version: 'PostgreSQL 16', schema: 'public', ssl: true },
    { database: 'postgres', version: 'PostgreSQL 16', schema: 'private', ssl: true },
    { database: 'postgres', version: 'PostgreSQL 16', schema: 'public', ssl: false },
  ])('reports each failed identity/TLS check without sensitive connection details', async (identity) => {
    const client = createClient([[identity]]);

    const error = await captureDiagnostic(inspectProductionDatabase(client, validEnvironment));
    expect(error).toMatchObject({ phase: 'database identity verification', category: 'identity verification' });
    expect(error.identityChecks).toMatchObject({
      databaseMatches: identity.database === 'postgres',
      schemaMatches: identity.schema === 'public',
      clientUsesTls: true,
      caAndHostnameVerified: true,
      postgresReportsTls: identity.ssl === true,
      configuredProjectRefMatches: true,
    });
    expect(formatPreflightDiagnostic(error)).not.toMatch(/postgresql:|password|hostname=.*|user=/i);
    expect(client.queries).toHaveLength(1);
    expect(client.ended).toBe(true);
  });

  it('distinguishes an unverified TLS peer from PostgreSQL transport encryption', async () => {
    const client = createClient([[
      { database: 'postgres', version: 'PostgreSQL 16', schema: 'public', ssl: true },
    ]]);
    client.connection = { stream: createTlsSocket(false, new Error('authorization failed')) };

    const error = await captureDiagnostic(inspectProductionDatabase(client, validEnvironment));
    expect(error.identityChecks).toMatchObject({
      databaseMatches: true,
      schemaMatches: true,
      clientUsesTls: true,
      caAndHostnameVerified: false,
      postgresReportsTls: true,
      configuredProjectRefMatches: true,
    });
    expect(formatPreflightDiagnostic(error)).not.toContain('authorization failed');
  });

  it('reports when the client stream is not TLS even if pg_stat_ssl says TLS', async () => {
    const client = createClient([[
      { database: 'postgres', version: 'PostgreSQL 16', schema: 'public', ssl: true },
    ]]);
    client.connection = { stream: {} };

    const error = await captureDiagnostic(inspectProductionDatabase(client, validEnvironment));
    expect(error.identityChecks).toMatchObject({
      clientUsesTls: false,
      caAndHostnameVerified: false,
      postgresReportsTls: true,
    });
  });

  it('reports a TLS failure phase and code without exposing endpoint details', async () => {
    const client = createClient();
    client.connect = async () => {
      throw Object.assign(new Error(`certificate check failed at postgresql://postgres:top-secret@db.${EXPECTED_DEMO_PROJECT_REF}.supabase.co:5432/postgres`), {
        code: 'ERR_TLS_CERT_ALTNAME_INVALID',
      });
    };

    await expect(inspectProductionDatabase(client, validEnvironment)).rejects.toMatchObject({
      phase: 'database connection',
      category: 'TLS',
      errorCode: 'ERR_TLS_CERT_ALTNAME_INVALID',
    });
  });

  it('classifies PostgreSQL authentication errors without printing credentials', async () => {
    const client = createClient();
    client.connect = async () => {
      throw Object.assign(new Error(`password authentication failed for user "demo-user" at postgresql://demo-user:db-secret@host.invalid/postgres`), {
        code: '28P01',
      });
    };

    let diagnostic: ProductionPreflightDiagnostic | undefined;
    try {
      await inspectProductionDatabase(client, validEnvironment);
    } catch (error) {
      diagnostic = error as ProductionPreflightDiagnostic;
    }

    expect(diagnostic).toBeInstanceOf(ProductionPreflightDiagnostic);
    expect(diagnostic).toMatchObject({ phase: 'database connection', category: 'authentication', errorCode: '28P01' });
    const output = formatPreflightDiagnostic(diagnostic!);
    expect(output).toContain('phase=database connection');
    expect(output).toContain('password authentication failed');
    expect(output).not.toContain('demo-user');
    expect(output).not.toContain('db-secret');
    expect(output).not.toContain('postgresql://');
  });

  it('classifies SQL failures and sanitizes keys and bearer tokens', async () => {
    const client = createClient();
    client.query = async () => {
      throw Object.assign(new Error('query failed; api_key=api-secret sb_secret_realkey Bearer access-token'), {
        code: '42501',
      });
    };

    let diagnostic: ProductionPreflightDiagnostic | undefined;
    try {
      await inspectProductionDatabase(client, validEnvironment);
    } catch (error) {
      diagnostic = error as ProductionPreflightDiagnostic;
    }

    expect(diagnostic).toMatchObject({ phase: 'identity SQL query', category: 'SQL query', errorCode: '42501' });
    const output = formatPreflightDiagnostic(diagnostic!);
    expect(output).not.toContain('api-secret');
    expect(output).not.toContain('sb_secret_realkey');
    expect(output).not.toContain('access-token');
    expect(client.ended).toBe(true);
  });
});
