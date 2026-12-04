import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { TLSSocket } from 'node:tls';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { assertSupabaseProductionDatabaseUrl } from '../src/shared/infrastructure/production-database-url.js';
import {
  createSecureSupabasePoolConfig,
  readSupabaseDatabaseCaCertificate,
} from '../src/shared/infrastructure/production-postgres-tls.js';

export const EXPECTED_DEMO_PROJECT_REF = 'iekhbecgwbznxdpmncvz';
const EXPECTED_DATABASE = 'postgres';
const EXPECTED_SCHEMA = 'public';
const EXPECTED_MIGRATION_COUNT = 7;

export interface ProductionPreflightEnvironment {
  DIRECT_URL?: string;
  SUPABASE_DEMO_PROJECT_REF?: string;
  SUPABASE_DB_CA_CERT_PATH?: string;
}

export interface QueryResultLike {
  rows: Record<string, unknown>[];
}

export interface ReadOnlyPostgresClient {
  connect(): Promise<unknown>;
  query(sql: string): Promise<QueryResultLike>;
  end(): Promise<void>;
  connection?: { stream?: unknown };
}

export interface DatabaseIdentity {
  database: string;
  version: string;
  schema: string;
  ssl: boolean;
}

export interface DatabaseIdentityChecks {
  databaseMatches: boolean;
  schemaMatches: boolean;
  clientUsesTls: boolean;
  caAndHostnameVerified: boolean;
  postgresReportsTls: boolean;
  configuredProjectRefMatches: boolean;
}

export type PreflightFailurePhase =
  | 'configuration validation'
  | 'database connection'
  | 'identity SQL query'
  | 'public tables SQL query'
  | 'database identity verification'
  | 'local migration inventory';

export type PreflightFailureCategory =
  | 'local validation'
  | 'TLS'
  | 'authentication'
  | 'connection'
  | 'SQL query'
  | 'identity verification'
  | 'local filesystem';

function safeErrorField(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const safe = value.replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 60);
  return safe || fallback;
}

export function sanitizeTechnicalMessage(message: string): string {
  return message
    .replace(/(?:postgres(?:ql)?|https?):\/\/[^\s"'`<>]+/gi, '[URL redacted]')
    .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [redacted]')
    .replace(/\bsb_(?:publishable|secret)_[a-zA-Z0-9_-]+/g, '[Supabase key redacted]')
    .replace(/\beyJ[a-zA-Z0-9_-]*\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\b/g, '[token redacted]')
    .replace(/\b(password|passwd|pwd|secret|token|api[_-]?key|apikey)\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1=[redacted]')
    .replace(/\bfor user\s+(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, 'for user [redacted]')
    .replace(/\b(host|hostname|user|username)\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1=[redacted]')
    .replace(/[\r\n\t]+/g, ' ')
    .slice(0, 400);
}

export class ProductionPreflightDiagnostic extends Error {
  readonly errorType: string;
  readonly errorCode?: string;
  readonly phase: PreflightFailurePhase;
  readonly category: PreflightFailureCategory;
  readonly identityChecks?: DatabaseIdentityChecks;

  constructor(
    phase: PreflightFailurePhase,
    category: PreflightFailureCategory,
    originalError: unknown,
    identityChecks?: DatabaseIdentityChecks,
  ) {
    const record = typeof originalError === 'object' && originalError !== null
      ? originalError as { name?: unknown; code?: unknown; message?: unknown }
      : undefined;
    const rawMessage = typeof record?.message === 'string'
      ? record.message
      : typeof originalError === 'string'
        ? originalError
        : 'Unknown error';
    super(sanitizeTechnicalMessage(rawMessage));
    this.name = 'ProductionPreflightDiagnostic';
    this.phase = phase;
    this.category = category;
    this.identityChecks = identityChecks;
    this.errorType = safeErrorField(record?.name, 'Error');
    const code = safeErrorField(record?.code, '');
    if (code) this.errorCode = code;
  }
}

export function formatPreflightDiagnostic(error: ProductionPreflightDiagnostic): string {
  const code = error.errorCode ? ` code=${error.errorCode}` : '';
  const checks = error.identityChecks
    ? `; checks=${formatIdentityChecks(error.identityChecks)}`
    : '';
  return `Production PostgreSQL preflight failed: phase=${error.phase}; category=${error.category}; type=${error.errorType}${code}; message=${error.message}${checks}`;
}

function formatIdentityChecks(checks: DatabaseIdentityChecks): string {
  return [
    `current_database=${checks.databaseMatches}`,
    `current_schema=${checks.schemaMatches}`,
    `client_tls=${checks.clientUsesTls}`,
    `ca_hostname_verified=${checks.caAndHostnameVerified}`,
    `pg_stat_ssl=${checks.postgresReportsTls}`,
    `configured_project_ref=${checks.configuredProjectRefMatches}`,
  ].join(',');
}

function inspectClientTls(client: ReadOnlyPostgresClient): {
  clientUsesTls: boolean;
  caAndHostnameVerified: boolean;
} {
  const stream = (client as ReadOnlyPostgresClient & {
    connection?: { stream?: unknown };
  }).connection?.stream;
  if (!(stream instanceof TLSSocket)) {
    return { clientUsesTls: false, caAndHostnameVerified: false };
  }

  return {
    clientUsesTls: true,
    // The client is created with the configured CA, rejectUnauthorized=true,
    // and Node's default hostname verifier. `authorized` is true only after
    // that TLS peer verification succeeds.
    caAndHostnameVerified: stream.authorized === true && !stream.authorizationError,
  };
}

function connectionFailureCategory(error: unknown): PreflightFailureCategory {
  const record = typeof error === 'object' && error !== null
    ? error as { code?: unknown; message?: unknown }
    : undefined;
  const code = typeof record?.code === 'string' ? record.code : '';
  const message = typeof record?.message === 'string' ? record.message : '';
  if (/TLS|CERT|SSL|SELF_SIGNED|CERTIFICATE/i.test(code) || /certificate|TLS|SSL/i.test(message)) {
    return 'TLS';
  }
  if (/^(28|AUTH)/i.test(code) || /authentication|password|not authorized/i.test(message)) {
    return 'authentication';
  }
  return 'connection';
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

/** Creates the preflight client with the explicit CA and strict hostname verification. */
export function createProductionPreflightClient(
  environment: ProductionPreflightEnvironment,
): Client {
  const connectionString = resolveProductionPreflightUrl(environment);
  const ca = readSupabaseDatabaseCaCertificate(environment.SUPABASE_DB_CA_CERT_PATH);
  return new Client({
    ...createSecureSupabasePoolConfig(connectionString, ca),
    application_name: 'sistema-matricula-production-preflight',
    connectionTimeoutMillis: 10_000,
  });
}

/** Executes read-only identity and public-table inspection queries. */
export async function inspectProductionDatabase(
  client: ReadOnlyPostgresClient,
  environment: ProductionPreflightEnvironment,
): Promise<{ identity: DatabaseIdentity; tables: string[]; checks: DatabaseIdentityChecks }> {
  try {
    resolveProductionPreflightUrl(environment);
  } catch (error) {
    throw new ProductionPreflightDiagnostic('configuration validation', 'local validation', error);
  }

  let phase: PreflightFailurePhase = 'database connection';
  try {
    await client.connect();
    phase = 'identity SQL query';
    const identityResult = await client.query(`
      SELECT
        current_database() AS database,
        version() AS version,
        current_schema() AS schema,
        COALESCE((
          SELECT ssl
          FROM pg_stat_ssl
          WHERE pid = pg_backend_pid()
        ), FALSE) AS ssl
    `);
    const identity = identityResult.rows[0] as unknown as DatabaseIdentity | undefined;
    const tls = inspectClientTls(client);
    const checks: DatabaseIdentityChecks = {
      databaseMatches: identity?.database === EXPECTED_DATABASE,
      schemaMatches: identity?.schema === EXPECTED_SCHEMA,
      clientUsesTls: tls.clientUsesTls,
      caAndHostnameVerified: tls.caAndHostnameVerified,
      postgresReportsTls: identity?.ssl === true,
      // resolveProductionPreflightUrl above already checked the fixed project
      // ref and the URL's allowed direct/session-pooler destination.
      configuredProjectRefMatches: true,
    };

    if (Object.values(checks).some((passed) => !passed)) {
      throw new ProductionPreflightDiagnostic(
        'database identity verification',
        'identity verification',
        new Error('Connected database identity, schema, or TLS state did not match the preflight requirements.'),
        checks,
      );
    }

    phase = 'public tables SQL query';
    const tablesResult = await client.query(`
      SELECT table_name AS name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `);

    return {
      identity: identity!,
      tables: tablesResult.rows.map((row) => String(row.name)),
      checks,
    };
  } catch (error) {
    if (error instanceof ProductionPreflightDiagnostic) throw error;
    const category = phase === 'database connection'
      ? connectionFailureCategory(error)
      : 'SQL query';
    throw new ProductionPreflightDiagnostic(phase, category, error);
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
  let client: Client;
  try {
    client = createProductionPreflightClient(process.env);
  } catch (error) {
    throw new ProductionPreflightDiagnostic('configuration validation', 'TLS', error);
  }

  const { identity, tables, checks } = await inspectProductionDatabase(client, process.env);
  let migrationCount: number;
  try {
    migrationCount = countLocalMigrations();
  } catch (error) {
    throw new ProductionPreflightDiagnostic('local migration inventory', 'local filesystem', error);
  }
  if (migrationCount !== EXPECTED_MIGRATION_COUNT) {
    throw new ProductionPreflightDiagnostic(
      'local migration inventory',
      'local filesystem',
      new Error(`Expected ${EXPECTED_MIGRATION_COUNT} migration directories; found ${migrationCount}.`),
    );
  }

  console.log(`Verified Supabase demo project ref: ${EXPECTED_DEMO_PROJECT_REF}`);
  console.log(`Identity checks: ${formatIdentityChecks(checks)}`);
  console.log(`PostgreSQL version: ${identity.version}`);
  console.log(`Public tables (${tables.length}): ${tables.length ? tables.join(', ') : '(none)'}`);
  console.log(`Local Prisma migrations: ${migrationCount}; next step is read-only prisma migrate status.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    const diagnostic = error instanceof ProductionPreflightDiagnostic
      ? error
      : new ProductionPreflightDiagnostic('database connection', 'connection', error);
    console.error(formatPreflightDiagnostic(diagnostic));
    console.error('No database writes were issued.');
    process.exitCode = 1;
  });
}
