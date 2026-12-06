import { config } from 'dotenv';

const SOURCE_DATABASE = 'matricula_test_clean';
const TARGET_DATABASE = 'matricula_document_approval_it';

export function documentApprovalIntegrationDatabaseUrl(): string {
  config({ path: '.env.test', override: false, quiet: true });
  const source = process.env.MATRICULA_TEST_DATABASE_URL;
  if (!source) throw new Error('MATRICULA_TEST_DATABASE_URL is required for approval integration tests.');
  let url: URL;
  try { url = new URL(source); } catch { throw new Error('The local test database URL is invalid.'); }

  const blocked = new Set(['host', 'hostaddr', 'port', 'dbname', 'database', 'service', 'target_session_attrs', 'load_balance_hosts']);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1'].includes(url.hostname.toLowerCase()) ||
    url.port !== '5433' ||
    url.pathname.replace(/^\//, '') !== SOURCE_DATABASE ||
    url.hash !== '' ||
    [...url.searchParams.keys()].some((key) => blocked.has(key.toLowerCase()))
  ) throw new Error('Approval integration tests require local matricula_test_clean credentials on port 5433.');

  url.pathname = `/${TARGET_DATABASE}`;
  return url.toString();
}

export function assertDocumentApprovalIntegrationDatabase(database: string): void {
  if (database !== TARGET_DATABASE) throw new Error('Approval integration is restricted to matricula_document_approval_it.');
}
