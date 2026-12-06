import { config } from 'dotenv';

const TEST_SOURCE_DATABASE = 'matricula_test_clean';
const DOCUMENT_INTEGRATION_DATABASE = 'matricula_document_confirmation_it';

/**
 * Uses only local test credentials, validates their source URL, and rewrites
 * the database path to the single disposable document-integration database.
 * The resulting URL must never be logged.
 */
export function documentIntegrationDatabaseUrl(): string {
  config({ path: '.env.test', override: false, quiet: true });
  const source = process.env.MATRICULA_TEST_DATABASE_URL;
  if (!source) throw new Error('MATRICULA_TEST_DATABASE_URL is required for document integration tests.');

  let url: URL;
  try {
    url = new URL(source);
  } catch {
    throw new Error('The local test database URL is invalid.');
  }

  const blockedParameters = new Set([
    'host', 'hostaddr', 'port', 'dbname', 'database', 'service',
    'target_session_attrs', 'load_balance_hosts',
  ]);
  const pathname = url.pathname.startsWith('/') ? url.pathname.slice(1) : url.pathname;
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1'].includes(url.hostname.toLowerCase()) ||
    url.port !== '5433' ||
    pathname !== TEST_SOURCE_DATABASE ||
    url.hash !== '' ||
    [...url.searchParams.keys()].some((key) => blockedParameters.has(key.toLowerCase()))
  ) {
    throw new Error('The credential source must be local matricula_test_clean on port 5433.');
  }

  url.pathname = `/${DOCUMENT_INTEGRATION_DATABASE}`;
  return url.toString();
}

export function assertDocumentIntegrationDatabase(database: string): void {
  if (database !== DOCUMENT_INTEGRATION_DATABASE) {
    throw new Error('Document integration tests are restricted to matricula_document_confirmation_it.');
  }
}
