import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rootCertificates } from 'node:tls';
import { createPrismaServiceAdapter } from './prisma.service.js';

const projectRef = 'iekhbecgwbznxdpmncvz';
const productionDatabaseUrl =
  `postgresql://postgres:fake-password@db.${projectRef}.supabase.co:5432/postgres?sslmode=verify-full&schema=public`;

describe('PrismaService runtime adapter configuration', () => {
  it('passes the CA and strict TLS options to the pg Pool created by PrismaPg', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'matricula-prisma-tls-'));
    const certificatePath = join(directory, 'supabase-ca.pem');
    const ca = `${rootCertificates[0]}\n`;
    writeFileSync(certificatePath, ca, { mode: 0o600 });

    const adapter = createPrismaServiceAdapter({
      NODE_ENV: 'production',
      DATABASE_URL: productionDatabaseUrl,
      SUPABASE_DEMO_PROJECT_REF: projectRef,
      SUPABASE_DB_CA_CERT_PATH: certificatePath,
    });

    try {
      const client = await adapter.connect();
      try {
        const pool = client.underlyingDriver();
        expect(pool.options).not.toHaveProperty('connectionString');
        expect(pool.options.host).toBe(`db.${projectRef}.supabase.co`);
        expect(pool.options.port).toBe(5432);
        expect(pool.options.database).toBe('postgres');
        expect(pool.options.ssl).toEqual({
          ca,
          rejectUnauthorized: true,
          minVersion: 'TLSv1.2',
        });
        expect(pool.options.ssl).not.toHaveProperty('checkServerIdentity');
        expect(pool.totalCount).toBe(0);
      } finally {
        await client.dispose();
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('fails before constructing PrismaPg when the production CA path is missing', () => {
    expect(() => createPrismaServiceAdapter({
      NODE_ENV: 'production',
      DATABASE_URL: productionDatabaseUrl,
      SUPABASE_DEMO_PROJECT_REF: projectRef,
    })).toThrow(/SUPABASE_DB_CA_CERT_PATH/);
  });

  it('preserves the local test connection-string configuration outside production', async () => {
    const adapter = createPrismaServiceAdapter({
      NODE_ENV: 'test',
      MATRICULA_TEST_DATABASE_URL:
        'postgresql://user:fake-password@127.0.0.1:5433/matricula_test_clean?schema=public',
    });

    const client = await adapter.connect();
    try {
      const pool = client.underlyingDriver();
      expect(pool.options.connectionString).toBe(
        'postgresql://user:fake-password@127.0.0.1:5433/matricula_test_clean?schema=public',
      );
      expect(pool.options.ssl).toBeUndefined();
      expect(pool.totalCount).toBe(0);
    } finally {
      await client.dispose();
    }
  });
});
