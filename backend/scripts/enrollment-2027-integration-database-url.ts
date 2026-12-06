const EXPECTED_HOST = '127.0.0.1';
const ALLOWED_PORT_DATABASE_PAIRS = new Set([
  '5551/matricula_enrollment_2027_final_it',
]);
const EXPECTED_DATABASES = new Set([...ALLOWED_PORT_DATABASE_PAIRS].map((target) => target.split('/')[1]!));
const DATABASE_URL_ENV = 'MATRICULA_ENROLLMENT_2027_UPGRADE_IT_DATABASE_URL';

export function enrollment2027IntegrationDatabaseUrl(value: string | undefined): string {
  if (!value) throw new Error(`${DATABASE_URL_ENV} is required.`);
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new Error('Integration database URL is invalid.'); }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)
    || parsed.hostname !== EXPECTED_HOST
    || !ALLOWED_PORT_DATABASE_PAIRS.has(`${parsed.port}/${parsed.pathname.slice(1)}`)
    || !parsed.username || !parsed.password
    || parsed.hash
    || [...parsed.searchParams.keys()].some((key) => key !== 'schema')
    || (parsed.searchParams.has('schema') && parsed.searchParams.get('schema') !== 'public')) {
    throw new Error('Integration database URL must target only the approved loopback PostgreSQL 17 test database.');
  }
  return value;
}

export function assertEnrollment2027IntegrationDatabase(database: string): void {
  if (!EXPECTED_DATABASES.has(database)) throw new Error('Connected database is not an explicitly approved isolated enrollment 2027 integration database.');
}
