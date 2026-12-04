import { assertSupabaseProductionDatabaseUrl } from './production-database-url.js';

const projectRef = 'abcdefghijklmnopqrst';
const directUrl = `postgresql://postgres:fake-password@db.${projectRef}.supabase.co:5432/postgres?sslmode=require`;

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

  it.each([
    ['local development', 'postgresql://postgres:fake-password@localhost:5433/matricula_dev?sslmode=require', projectRef],
    ['local tests', 'postgresql://postgres:fake-password@127.0.0.1:5433/matricula_test_clean?sslmode=require', projectRef],
    ['wrong project host', 'postgresql://postgres:fake-password@db.zzzzzzzzzzzzzzzzzzzz.supabase.co:5432/postgres?sslmode=require', projectRef],
    ['missing SSL', `postgresql://postgres:fake-password@db.${projectRef}.supabase.co:5432/postgres`, projectRef],
    ['disabled SSL', `postgresql://postgres:fake-password@db.${projectRef}.supabase.co:5432/postgres?sslmode=disable`, projectRef],
    ['transaction pooler', `postgresql://postgres.${projectRef}:fake-password@aws-0-us-west-1.pooler.supabase.com:6543/postgres?sslmode=require`, projectRef],
    ['wrong database', `postgresql://postgres:fake-password@db.${projectRef}.supabase.co:5432/other?sslmode=require`, projectRef],
    ['routing override', `${directUrl}&host=localhost`, projectRef],
  ])('rejects %s without returning URL details', (_case, value, expectedRef) => {
    expect(() => assertSupabaseProductionDatabaseUrl(value, expectedRef)).toThrow(/DIRECT_URL/);
  });

  it('rejects a project ref that does not match the expected ref', () => {
    expect(() => assertSupabaseProductionDatabaseUrl(directUrl, 'zzzzzzzzzzzzzzzzzzzz')).toThrow(/DIRECT_URL/);
  });

  it('requires an explicit valid expected project ref', () => {
    expect(() => assertSupabaseProductionDatabaseUrl(directUrl, undefined)).toThrow(/SUPABASE_DEMO_PROJECT_REF/);
  });
});
