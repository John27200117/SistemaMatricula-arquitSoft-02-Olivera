import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { assertSupabaseProductionDatabaseUrl } from '../src/shared/infrastructure/production-database-url.js';

export const EXPECTED_DEMO_PROJECT_REF = 'iekhbecgwbznxdpmncvz';
const EXPECTED_DATABASE = 'postgres';
const EXPECTED_SCHEMA = 'public';
const EXPECTED_MIGRATION_COUNT = 7;

export interface ProductionPreflightEnvironment {
  DIRECT_URL?: string;
  SUPABASE_DEMO_PROJECT_REF?: string;
}

export interface QueryResultLike {
  rows: Record<string, unknown>[];
}

export interface ReadOnlyPostgresClient {
  connect(): Promise<unknown>;
  query(sql: string): Promise<QueryResultLike>;
  end(): Promise<void>;
}

export interface DatabaseIdentity {
  database: string;
  user: string;
  version: string;
  schema: string;
  ssl: boolean;
}

/** Validates the fixed demo destination without ever logging its connection URL. */
export function resolveProductionPreflightUrl(
  environment: ProductionPreflightEnvironment,
): string {
  if (environment.SUPABASE_DEMO_PROJECT_REF !== EXPECTED_DEMO_PROJECT_REF) {
    throw new Error('SUPABASE_DEMO_PROJECT_REF does not match the authorized demo project.');
  }

  return assertSupabaseProductionDatabaseUrl(
    environment.DIRECT_URL,
    EXPECTED_DEMO_PROJECT_REF,
    'DIRECT_URL',
  );
}

/** Executes read-only identity and public-table inspection queries. */
export async function inspectProductionDatabase(
  client: ReadOnlyPostgresClient,
  environment: ProductionPreflightEnvironment,
): Promise<{ identity: DatabaseIdentity; tables: string[] }> {
  resolveProductionPreflightUrl(environment);

  try {
    await client.connect();
    const identityResult = await client.query(`
      SELECT
        current_database() AS database,
        current_user AS "user",
        version() AS version,
        current_schema() AS schema,
        COALESCE((
          SELECT ssl
          FROM pg_stat_ssl
          WHERE pid = pg_backend_pid()
        ), FALSE) AS ssl
    `);
    const identity = identityResult.rows[0] as unknown as DatabaseIdentity | undefined;

    if (
      !identity ||
      identity.database !== EXPECTED_DATABASE ||
      identity.schema !== EXPECTED_SCHEMA ||
      identity.ssl !== true
    ) {
      throw new Error('Connected database identity, schema, or TLS state did not match the preflight requirements.');
    }

    const tablesResult = await client.query(`
      SELECT table_name AS name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `);

    return {
      identity,
      tables: tablesResult.rows.map((row) => String(row.name)),
    };
  } finally {
    await client.end().catch(() => undefined);
  }
}

export function countLocalMigrations(): number {
  const migrationsPath = fileURLToPath(new URL('../prisma/migrations/', import.meta.url));
  return readdirSync(migrationsPath, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^\d{14}_/.test(entry.name))
    .length;
}

async function main(): Promise<void> {
  const connectionString = resolveProductionPreflightUrl(process.env);
  const client = new Client({
    connectionString,
    ssl: { rejectUnauthorized: true },
    application_name: 'sistema-matricula-production-preflight',
    connectionTimeoutMillis: 10_000,
  });

  const { identity, tables } = await inspectProductionDatabase(client, process.env);
  const migrationCount = countLocalMigrations();
  if (migrationCount !== EXPECTED_MIGRATION_COUNT) {
    throw new Error(`Expected ${EXPECTED_MIGRATION_COUNT} migration directories; found ${migrationCount}.`);
  }

  console.log(`Verified Supabase demo project ref: ${EXPECTED_DEMO_PROJECT_REF}`);
  console.log(`Database: ${identity.database}; schema: ${identity.schema}; TLS: enabled`);
  console.log(`Database user: ${identity.user}`);
  console.log(`PostgreSQL version: ${identity.version}`);
  console.log(`Public tables (${tables.length}): ${tables.length ? tables.join(', ') : '(none)'}`);
  console.log(`Local Prisma migrations: ${migrationCount}; next step is read-only prisma migrate status.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => {
    console.error('Production PostgreSQL preflight failed. No database writes were issued.');
    process.exitCode = 1;
  });
}
