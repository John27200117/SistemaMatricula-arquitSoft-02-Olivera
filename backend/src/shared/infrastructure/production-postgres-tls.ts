import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { X509Certificate } from 'node:crypto';
import type { PoolConfig } from 'pg';
import { assertSupabaseProductionDatabaseUrl } from './production-database-url.js';

export const PRODUCTION_CA_PATH_ENV = 'SUPABASE_DB_CA_CERT_PATH';

/** Reads and validates the public CA certificate supplied as a Render Secret File. */
export function readSupabaseDatabaseCaCertificate(
  certificatePath: string | undefined,
  readFile: (path: string) => string = (path) => readFileSync(path, 'utf8'),
): string {
  if (!certificatePath?.trim()) {
    throw new Error(`${PRODUCTION_CA_PATH_ENV} is required for production PostgreSQL TLS.`);
  }
  if (!isAbsolute(certificatePath)) {
    throw new Error(`${PRODUCTION_CA_PATH_ENV} must be an absolute file path.`);
  }

  let pem: string;
  try {
    pem = readFile(certificatePath).trim();
  } catch {
    throw new Error(`${PRODUCTION_CA_PATH_ENV} could not be read.`);
  }
  if (!pem) throw new Error(`${PRODUCTION_CA_PATH_ENV} is empty.`);

  try {
    const certificate = new X509Certificate(pem);
    if (!certificate.ca) throw new Error('not a CA');
  } catch {
    throw new Error(`${PRODUCTION_CA_PATH_ENV} must contain a valid CA certificate in PEM format.`);
  }

  return `${pem}\n`;
}

export interface SecurePostgresTlsOptions {
  ca: string;
  rejectUnauthorized: true;
  minVersion: 'TLSv1.2';
}

export function createSupabasePostgresTlsOptions(ca: string): SecurePostgresTlsOptions {
  return { ca, rejectUnauthorized: true, minVersion: 'TLSv1.2' };
}

/**
 * Builds a node-postgres config from parsed URL components, then explicitly
 * overrides every URL-derived SSL option. Node's default hostname validation
 * remains enabled because no checkServerIdentity override is supplied.
 */
export function createSecureSupabasePoolConfig(
  connectionString: string,
  ca: string,
): PoolConfig {
  const url = new URL(connectionString);
  const queryKeys = [...url.searchParams.keys()].map((key) => key.toLowerCase());
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.searchParams.get('sslmode') !== 'verify-full' ||
    queryKeys.some((key) => !['sslmode', 'schema'].includes(key))
  ) {
    throw new Error('Production PostgreSQL URL has unsupported connection options.');
  }

  const port = Number(url.port);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!url.hostname || !Number.isInteger(port) || port < 1 || port > 65535 || !database) {
    throw new Error('Production PostgreSQL URL is incomplete.');
  }

  return {
    host: url.hostname,
    port,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
    ssl: createSupabasePostgresTlsOptions(ca),
  };
}

/**
 * Prisma's migration connector reads sslcert as the PostgreSQL root CA path.
 * The strict validation mode checks the certificate and server identity.
 */
export function createPrismaMigrationTlsUrl(
  connectionString: string | undefined,
  expectedProjectRef: string | undefined,
  certificatePath: string | undefined,
): string {
  const validated = assertSupabaseProductionDatabaseUrl(
    connectionString,
    expectedProjectRef,
  );
  // Validate the file before Prisma CLI can attempt any network connection.
  readSupabaseDatabaseCaCertificate(certificatePath);

  const url = new URL(validated);
  // Prisma's migration connector uses sslaccept=strict for certificate and
  // hostname checks. The Node pg adapter uses sslmode=verify-full directly.
  url.searchParams.set('sslmode', 'require');
  url.searchParams.set('sslcert', certificatePath!);
  url.searchParams.set('sslaccept', 'strict');
  return url.toString();
}
