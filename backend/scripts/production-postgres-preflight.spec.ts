import {
  EXPECTED_DEMO_PROJECT_REF,
  ProductionPreflightDiagnostic,
  countLocalMigrations,
  formatPreflightDiagnostic,
  inspectProductionDatabase,
  resolveProductionPreflightUrl,
  type ReadOnlyPostgresClient,
} from './production-postgres-preflight.js';

const databaseUrl = `postgresql://postgres:fake-password@db.${EXPECTED_DEMO_PROJECT_REF}.supabase.co:5432/postgres?sslmode=require`;
const validEnvironment = {
  DIRECT_URL: databaseUrl,
  SUPABASE_DEMO_PROJECT_REF: EXPECTED_DEMO_PROJECT_REF,
};

interface FakeClient extends ReadOnlyPostgresClient {
  queries: string[];
  connected: boolean;
  ended: boolean;
}

function createClient(rows: Record<string, unknown>[][] = []): FakeClient {
  const queries: string[] = [];
  let queryIndex = 0;
  const client: FakeClient = {
    queries,
    connected: false,
    ended: false,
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

describe('production PostgreSQL preflight', () => {
  it('finds the seven migration directories expected for this preflight', () => {
    expect(countLocalMigrations()).toBe(7);
  });

  it('accepts only the authorized project reference and validates DIRECT_URL', () => {
    expect(resolveProductionPreflightUrl(validEnvironment)).toBe(databaseUrl);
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
    'postgresql://postgres:fake-password@localhost:5433/matricula_dev?sslmode=require',
    `postgresql://postgres:fake-password@db.${EXPECTED_DEMO_PROJECT_REF}.supabase.co:5432/matricula_test_clean?sslmode=require`,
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
    expect(result.tables).toEqual(['_prisma_migrations', 'student']);
    expect(client.ended).toBe(true);
  });

  it.each([
    { database: 'other', user: 'postgres', version: 'PostgreSQL 16', schema: 'public', ssl: true },
    { database: 'postgres', user: 'postgres', version: 'PostgreSQL 16', schema: 'private', ssl: true },
    { database: 'postgres', user: 'postgres', version: 'PostgreSQL 16', schema: 'public', ssl: false },
  ])('rejects an unexpected database identity, schema, or TLS state', async (identity) => {
    const client = createClient([[identity]]);

    await expect(inspectProductionDatabase(client, validEnvironment)).rejects.toThrow(/identity/);
    expect(client.queries).toHaveLength(1);
    expect(client.ended).toBe(true);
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
