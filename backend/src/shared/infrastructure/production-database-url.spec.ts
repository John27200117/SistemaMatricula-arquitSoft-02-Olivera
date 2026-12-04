import { assertSupabaseProductionDatabaseUrl } from './production-database-url.js';

const projectRef = 'abcdefghijklmnopqrst';
const directUrl = `postgresql://postgres:fake-password@db.${projectRef}.supabase.co:5432/postgres?sslmode=verify-full`;

describe('assertSupabaseProductionDatabaseUrl', () => {
  it('accepts a direct SSL connection for the configured Supabase project', () => {
    expect(assertSupabaseProductionDatabaseUrl(directUrl, projectRef)).toBe(directUrl);
  });

  it('accepts the public schema parameter without allowing alternate routing parameters', () => {
    const url = `${directUrl}&schema=public`;
    expect(assertSupabaseProductionDatabaseUrl(url, projectRef)).toBe(url);
  });

  it('accepts a session-pooler SSL connection whose username includes the expected project ref', () => {
    const url = `postgresql://postgres.${projectRef}:fake-password@aws-0-us-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full`;
    expect(assertSupabaseProductionDatabaseUrl(url, projectRef)).toBe(url);
  });

  it('accepts URL-encoded reserved characters in session-pooler credentials', () => {
    const url = `postgresql://postgres.${projectRef}:p%40ss%3Aword%23%2F%3F%25@aws-0-us-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full`;
    expect(assertSupabaseProductionDatabaseUrl(url, projectRef)).toBe(url);
  });

  it('reports malformed URI syntax before any destination validation or connection', () => {
    const malformedUrl = `postgresql://postgres.${projectRef}:fake-password@aws-0-us-west-1.pooler.supabase.com:not-a-port/postgres?sslmode=verify-full`;
    expect(() => assertSupabaseProductionDatabaseUrl(malformedUrl, projectRef))
      .toThrow('DIRECT_URL is not a valid PostgreSQL URL.');
  });

  it.each([
    ['local development', 'postgresql://postgres:fake-password@localhost:5433/matricula_dev?sslmode=verify-full', projectRef],
    ['local tests', 'postgresql://postgres:fake-password@127.0.0.1:5433/matricula_test_clean?sslmode=verify-full', projectRef],
    ['wrong project host', 'postgresql://postgres:fake-password@db.zzzzzzzzzzzzzzzzzzzz.supabase.co:5432/postgres?sslmode=verify-full', projectRef],
    ['missing SSL', `postgresql://postgres:fake-password@db.${projectRef}.supabase.co:5432/postgres`, projectRef],
    ['weaker SSL mode', `postgresql://postgres:fake-password@db.${projectRef}.supabase.co:5432/postgres?sslmode=require`, projectRef],
    ['disabled SSL', `postgresql://postgres:fake-password@db.${projectRef}.supabase.co:5432/postgres?sslmode=disable`, projectRef],
    ['transaction pooler', `postgresql://postgres.${projectRef}:fake-password@aws-0-us-west-1.pooler.supabase.com:6543/postgres?sslmode=verify-full`, projectRef],
    ['wrong database', `postgresql://postgres:fake-password@db.${projectRef}.supabase.co:5432/other?sslmode=verify-full`, projectRef],
    ['routing override', `${directUrl}&host=localhost`, projectRef],
  ])('rejects %s without returning URL details', (_case, value, expectedRef) => {
    expect(() => assertSupabaseProductionDatabaseUrl(value, expectedRef)).toThrow(/DIRECT_URL/);
  });

  it('rejects a project ref that does not match the expected ref', () => {
    expect(() => assertSupabaseProductionDatabaseUrl(directUrl, 'zzzzzzzzzzzzzzzzzzzz')).toThrow(/DIRECT_URL/);
  });

  it('rejects URL parameters that could replace the configured CA or TLS policy', () => {
    for (const parameter of ['sslrootcert=/tmp/ca.pem', 'sslaccept=accept_invalid_certs', 'sslmode=no-verify']) {
      const value = `${directUrl}&${parameter}`;
      expect(() => assertSupabaseProductionDatabaseUrl(value, projectRef)).toThrow(/DIRECT_URL/);
    }
  });

  it('requires an explicit valid expected project ref', () => {
    expect(() => assertSupabaseProductionDatabaseUrl(directUrl, undefined)).toThrow(/SUPABASE_DEMO_PROJECT_REF/);
  });
});
