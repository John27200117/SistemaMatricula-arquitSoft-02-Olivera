import { config } from 'dotenv';

const SOURCE_DATABASE = 'matricula_test_clean';
const TARGET_DATABASE = 'matricula_student_identity_it';

/** Reuses only local test credentials while pinning the destination database. */
export function studentIdentityIntegrationDatabaseUrl(): string {
  config({ path: '.env.test', override: false, quiet: true });
  const source = process.env.MATRICULA_TEST_DATABASE_URL;
  if (!source) throw new Error('MATRICULA_TEST_DATABASE_URL is required for identity integration tests.');

  let url: URL;
  try { url = new URL(source); } catch { throw new Error('The local test database URL is invalid.'); }

  const forbiddenParameters = new Set([
    'host', 'hostaddr', 'port', 'dbname', 'database', 'service',
    'target_session_attrs', 'load_balance_hosts',
  ]);
  const sourceDatabase = url.pathname.replace(/^\//, '');
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1'].includes(url.hostname.toLowerCase()) ||
    url.port !== '5433' ||
    sourceDatabase !== SOURCE_DATABASE ||
    url.hash !== '' ||
    [...url.searchParams.keys()].some((key) => forbiddenParameters.has(key.toLowerCase()))
  ) {
    throw new Error('Identity integration tests require local matricula_test_clean credentials on port 5433.');
  }

  url.pathname = `/${TARGET_DATABASE}`;
  return url.toString();
}

export function assertStudentIdentityIntegrationDatabase(database: string): void {
  if (database !== TARGET_DATABASE) {
    throw new Error('Identity integration tests are restricted to matricula_student_identity_it.');
  }
}
