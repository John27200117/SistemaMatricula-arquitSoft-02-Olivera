import { assertSupabaseProductionDatabaseUrl } from './production-database-url.js';

const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1']);
const ALLOWED_DATABASE = 'matricula_dev';
const ALLOWED_PORT = '5433';
const ALLOWED_TEST_DATABASE = 'matricula_test_clean';
const FORBIDDEN_ROUTING_PARAMETERS = new Set([
  'host',
  'hostaddr',
  'port',
  'dbname',
  'database',
  'service',
  'target_session_attrs',
  'load_balance_hosts',
]);
const FORBIDDEN_TEST_ROUTING_PARAMETERS = new Set([
  ...FORBIDDEN_ROUTING_PARAMETERS,
  'target_session_attrs',
  'load_balance_hosts',
]);

const DATABASE_COMMANDS = new Set(['db', 'migrate', 'studio']);

/**
 * Validates URL components without including the URL in any error message.
 * Callers retain the original string for the PostgreSQL driver and must not log it.
 */
export function assertMatriculaDevUrl(
  value: string | undefined,
  variableName: 'DIRECT_URL' | 'DATABASE_URL',
): string {
  if (!value) {
    throw new Error(
      `${variableName} is required; local operations allow only matricula_dev on localhost:5433.`,
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(
      `${variableName} is not a valid PostgreSQL URL; local operations allow only matricula_dev on localhost:5433.`,
    );
  }

  const protocolAllowed =
    parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:';
  const hostAllowed = ALLOWED_HOSTS.has(parsed.hostname.toLowerCase());
  const database = parsed.pathname.startsWith('/')
    ? parsed.pathname.slice(1)
    : parsed.pathname;
  const hasRoutingOverride = [...parsed.searchParams.keys()].some((key) =>
    FORBIDDEN_ROUTING_PARAMETERS.has(key.toLowerCase()),
  );

  if (
    !protocolAllowed ||
    !hostAllowed ||
    parsed.port !== ALLOWED_PORT ||
    database !== ALLOWED_DATABASE ||
    hasRoutingOverride
  ) {
    throw new Error(
      `${variableName} must target matricula_dev on localhost or 127.0.0.1:5433.`,
    );
  }

  return value;
}

/** Restricts functional test connections to the isolated local test database. */
export function assertMatriculaTestUrl(
  value: string | undefined,
  variableName: 'MATRICULA_TEST_DATABASE_URL' = 'MATRICULA_TEST_DATABASE_URL',
): string {
  return assertLocalDatabaseUrl(value, variableName, ALLOWED_TEST_DATABASE);
}

export function assertMatriculaTestShadowUrl(value: string | undefined): string {
  return assertLocalDatabaseUrl(
    value,
    'MATRICULA_TEST_SHADOW_DATABASE_URL',
    'matricula_test_clean_shadow',
  );
}

function assertLocalDatabaseUrl(
  value: string | undefined,
  variableName: string,
  expectedDatabase: string,
): string {
  const errorMessage = `${variableName} must target ${expectedDatabase} on localhost or 127.0.0.1:5433.`;

  if (!value) {
    throw new Error(`${variableName} is required; ${errorMessage}`);
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${variableName} is not a valid PostgreSQL URL; ${errorMessage}`);
  }

  const protocolAllowed =
    parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:';
  const hostAllowed = ALLOWED_HOSTS.has(parsed.hostname.toLowerCase());
  const database = parsed.pathname.startsWith('/')
    ? parsed.pathname.slice(1)
    : parsed.pathname;
  const hasRoutingOverride = [...parsed.searchParams.keys()].some((key) =>
    FORBIDDEN_TEST_ROUTING_PARAMETERS.has(key.toLowerCase()),
  );

  if (
    !protocolAllowed ||
    !hostAllowed ||
    parsed.port !== ALLOWED_PORT ||
    database !== expectedDatabase ||
    parsed.hash !== '' ||
    hasRoutingOverride
  ) {
    throw new Error(errorMessage);
  }

  return value;
}

/** Selects a database explicitly for NestJS without cross-environment fallbacks. */
export function resolvePrismaServiceDatabaseUrl(
  environment: Readonly<Record<string, string | undefined>>,
): string {
  if (environment.NODE_ENV === 'test') {
    return assertMatriculaTestUrl(environment.MATRICULA_TEST_DATABASE_URL);
  }

  const databaseUrl = environment.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL must be configured to initialize Prisma.');
  }

  if (environment.NODE_ENV === 'production') {
    return assertSupabaseProductionDatabaseUrl(
      databaseUrl,
      environment.SUPABASE_DEMO_PROJECT_REF,
      'DATABASE_URL',
    );
  }

  return assertMatriculaDevUrl(databaseUrl, 'DATABASE_URL');
}

/**
 * Prisma loads its config for commands such as `generate` that do not use a
 * database URL. Validate the local target only for commands that connect.
 */
export function resolvePrismaConfigDatabaseUrl(
  command: string | undefined,
  value: string | undefined,
): string {
  if (!command || !DATABASE_COMMANDS.has(command)) return '';
  return assertMatriculaDevUrl(value, 'DIRECT_URL');
}
