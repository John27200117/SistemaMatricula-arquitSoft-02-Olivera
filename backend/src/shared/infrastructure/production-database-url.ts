const SUPABASE_DIRECT_HOST = (projectRef: string) => `db.${projectRef}.supabase.co`;
const SUPABASE_POOLER_SUFFIX = '.pooler.supabase.com';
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

/** Validates the production migration target without logging the connection URL. */
export function assertSupabaseProductionDatabaseUrl(
  value: string | undefined,
  expectedProjectRef: string | undefined,
  variableName = 'DIRECT_URL',
): string {
  if (!expectedProjectRef || !/^[a-z0-9]{20}$/.test(expectedProjectRef)) {
    throw new Error('SUPABASE_DEMO_PROJECT_REF must be the expected 20-character Supabase project ref.');
  }
  if (!value) throw new Error(`${variableName} is required for production PostgreSQL access.`);

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${variableName} is not a valid PostgreSQL URL.`);
  }

  const protocolAllowed = parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:';
  const database = parsed.pathname.replace(/^\//, '');
  const queryKeys = [...parsed.searchParams.keys()].map((key) => key.toLowerCase());
  const sslModes = parsed.searchParams.getAll('sslmode');
  const schemas = parsed.searchParams.getAll('schema');
  const sslMode = sslModes[0]?.toLowerCase();
  const sslRequired = ['require', 'verify-ca', 'verify-full'].includes(sslMode ?? '');
  const hasRoutingOverride = queryKeys.some((key) =>
    FORBIDDEN_ROUTING_PARAMETERS.has(key.toLowerCase()),
  );
  const hostname = parsed.hostname.toLowerCase();
  const isDirectConnection =
    hostname === SUPABASE_DIRECT_HOST(expectedProjectRef) && parsed.port === '5432';
  const isSessionPooler =
    hostname.endsWith(SUPABASE_POOLER_SUFFIX) &&
    /^aws-[a-z0-9-]+\.pooler\.supabase\.com$/.test(hostname) &&
    parsed.port === '5432' &&
    parsed.username.toLowerCase().endsWith(`.${expectedProjectRef}`);

  if (
    !protocolAllowed ||
    !sslRequired ||
    sslModes.length !== 1 ||
    queryKeys.some((key) => !['sslmode', 'schema'].includes(key)) ||
    (schemas.length > 0 && (schemas.length !== 1 || schemas[0] !== 'public')) ||
    database !== 'postgres' ||
    hasRoutingOverride ||
    parsed.hash !== '' ||
    (!isDirectConnection && !isSessionPooler)
  ) {
    throw new Error(
      `${variableName} must use SSL and target the configured Supabase project database via direct or session-mode connection.`,
    );
  }

  return value;
}
