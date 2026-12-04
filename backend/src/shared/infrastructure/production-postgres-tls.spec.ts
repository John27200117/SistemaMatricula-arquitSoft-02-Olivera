import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rootCertificates, checkServerIdentity } from 'node:tls';
import { X509Certificate } from 'node:crypto';
import {
  createPrismaMigrationTlsUrl,
  createSecureSupabasePoolConfig,
  createSupabasePostgresTlsOptions,
  readSupabaseDatabaseCaCertificate,
} from './production-postgres-tls.js';

const projectRef = 'iekhbecgwbznxdpmncvz';
const databaseUrl = `postgresql://postgres:fake-password@db.${projectRef}.supabase.co:5432/postgres?sslmode=verify-full&schema=public`;

function withCaFile<T>(run: (path: string) => T): T {
  const directory = mkdtempSync(join(tmpdir(), 'matricula-ca-test-'));
  const path = join(directory, 'test-root-ca.pem');
  writeFileSync(path, `${rootCertificates[0]}\n`, { mode: 0o600 });
  try {
    return run(path);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe('production PostgreSQL TLS configuration', () => {
  it('loads a valid CA certificate and explicitly requires authorization', () => {
    withCaFile((path) => {
      const ca = readSupabaseDatabaseCaCertificate(path);
      const certificate = new X509Certificate(ca);
      expect(certificate.ca).toBe(true);
      expect(createSupabasePostgresTlsOptions(ca)).toMatchObject({
        ca,
        rejectUnauthorized: true,
        minVersion: 'TLSv1.2',
      });
    });
  });

  it('fails closed when the CA path is missing or the file cannot be read', () => {
    expect(() => readSupabaseDatabaseCaCertificate(undefined)).toThrow(/SUPABASE_DB_CA_CERT_PATH/);
    expect(() => readSupabaseDatabaseCaCertificate(join(tmpdir(), 'missing-ca.pem')))
      .toThrow(/could not be read/);
  });

  it('rejects malformed or non-CA certificates before opening a connection', () => {
    expect(() => readSupabaseDatabaseCaCertificate('/tmp/ca.pem', () => 'not a certificate'))
      .toThrow(/valid CA certificate/);
    expect(() => readSupabaseDatabaseCaCertificate('/tmp/ca.pem', () => ''))
      .toThrow(/is empty/);
  });

  it('keeps TLS verification enabled and prevents URL SSL settings from overriding the CA', () => {
    withCaFile((path) => {
      const ca = readSupabaseDatabaseCaCertificate(path);
      const config = createSecureSupabasePoolConfig(databaseUrl, ca);
      expect(config.host).toBe(`db.${projectRef}.supabase.co`);
      expect(config.ssl).toMatchObject({ ca, rejectUnauthorized: true, minVersion: 'TLSv1.2' });
      expect(config.ssl).not.toHaveProperty('checkServerIdentity');
      expect(config.ssl).not.toBe(false);
    });
  });

  it('leaves Node hostname verification enabled and rejects a mismatched host', () => {
    const certificate = new X509Certificate(rootCertificates[0]);
    const identityError = checkServerIdentity('wrong.example.invalid', certificate as never);
    expect((identityError as (Error & { code?: string }) | undefined)?.code)
      .toBe('ERR_TLS_CERT_ALTNAME_INVALID');
  });

  it('does not disable rejection of certificates outside the configured CA trust', () => {
    const options = createSupabasePostgresTlsOptions(rootCertificates[0]);
    expect(options.rejectUnauthorized).toBe(true);
    expect(options.ca).toBe(rootCertificates[0]);
  });

  it('configures Prisma migration TLS with the same CA and strict verification', () => {
    withCaFile((path) => {
      const url = createPrismaMigrationTlsUrl(databaseUrl, projectRef, path);
      const parsed = new URL(url);
      expect(parsed.searchParams.get('sslcert')).toBe(path);
      expect(parsed.searchParams.get('sslaccept')).toBe('strict');
      expect(parsed.searchParams.get('sslmode')).toBe('require');
      expect(parsed.hostname).toBe(`db.${projectRef}.supabase.co`);
      expect(parsed.pathname).toBe('/postgres');
    });
  });

  it('rejects a CA path when the production destination is not the authorized project', () => {
    withCaFile((path) => {
      expect(() => createPrismaMigrationTlsUrl(
        'postgresql://user:password@db.otherprojectref000000.supabase.co:5432/postgres?sslmode=verify-full',
        projectRef,
        path,
      )).toThrow(/DIRECT_URL/);
    });
  });
});
