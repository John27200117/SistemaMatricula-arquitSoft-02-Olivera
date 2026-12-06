const EXPECTED_HOST = '127.0.0.1';
const ALLOWED_PORT_DATABASE_PAIRS = new Set([
  '5551/matricula_enrollment_2027_final_it',
  '5552/matricula_enrollment_2027_scope_it',
]);
const EXPECTED_DATABASES = new Set([...ALLOWED_PORT_DATABASE_PAIRS].map((target) => target.split('/')[1]!));
const DATABASE_URL_ENV = 'MATRICULA_ENROLLMENT_2027_UPGRADE_IT_DATABASE_URL';

export function enrollment2027IntegrationDatabaseUrl(value: string | undefined): string {
  if (!value) throw new Error(`${DATABASE_URL_ENV} is required.`);
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new Error('Integration database URL is invalid.'); }
  const failedChecks = [
    ...(!['postgres:', 'postgresql:'].includes(parsed.protocol) ? ['protocolAllowed'] : []),
    ...(parsed.hostname !== EXPECTED_HOST ? ['hostAllowed'] : []),
    ...(![...ALLOWED_PORT_DATABASE_PAIRS].some((target) => target.split('/')[0] === parsed.port)
      ? ['portAllowed'] : []),
    ...(![...ALLOWED_PORT_DATABASE_PAIRS].some((target) => target.split('/')[1] === parsed.pathname.slice(1))
      ? ['databaseAllowed'] : []),
    ...(!ALLOWED_PORT_DATABASE_PAIRS.has(`${parsed.port}/${parsed.pathname.slice(1)}`)
      ? ['portDatabasePairAllowed'] : []),
    ...(!parsed.username ? ['usernamePresent'] : []),
    ...(!parsed.password ? ['passwordPresent'] : []),
    ...(Boolean(parsed.hash) ? ['fragmentAbsent'] : []),
    ...([...parsed.searchParams.keys()].some((key) => key !== 'schema') ? ['queryParametersAllowed'] : []),
    ...(parsed.searchParams.has('schema') && parsed.searchParams.get('schema') !== 'public' ? ['schemaIsPublic'] : []),
  ];
  if (failedChecks.length > 0) {
    throw new Error(`Integration database URL failed safe target checks: ${failedChecks.join(', ')}.`);
  }
  return value;
}

export function assertEnrollment2027IntegrationDatabase(database: string): void {
  if (!EXPECTED_DATABASES.has(database)) throw new Error('Connected database is not an explicitly approved isolated enrollment 2027 integration database.');
}
