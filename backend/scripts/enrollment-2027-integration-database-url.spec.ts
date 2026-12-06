import { assertEnrollment2027IntegrationDatabase, enrollment2027IntegrationDatabaseUrl } from './enrollment-2027-integration-database-url.js';

const url = 'postgresql://integration:local-only@127.0.0.1:5551/matricula_enrollment_2027_final_it?schema=public';
const scopeFixUrl = 'postgresql://integration:local-only@127.0.0.1:5552/matricula_enrollment_2027_scope_it?schema=public';

describe('enrollment 2027 PostgreSQL integration target', () => {
  it('accepts only the explicitly allowlisted loopback isolated databases', () => {
    expect(enrollment2027IntegrationDatabaseUrl(url)).toBe(url);
    expect(enrollment2027IntegrationDatabaseUrl(scopeFixUrl)).toBe(scopeFixUrl);
    expect(() => assertEnrollment2027IntegrationDatabase('matricula_enrollment_2027_scope_it')).not.toThrow();
    expect(() => assertEnrollment2027IntegrationDatabase('matricula_enrollment_2027_upgrade_it')).toThrow();
    expect(() => assertEnrollment2027IntegrationDatabase('matricula_enrollment_2027_concurrency_it')).toThrow();
    expect(() => assertEnrollment2027IntegrationDatabase('matricula_test_clean')).toThrow();
    expect(() => assertEnrollment2027IntegrationDatabase('postgres')).toThrow();
  });

  it.each([
    'postgresql://u:p@localhost:5551/matricula_enrollment_2027_final_it',
    'postgresql://u:p@127.0.0.1:5433/matricula_enrollment_2027_final_it',
    'postgresql://u:p@127.0.0.1:5549/matricula_enrollment_2027_upgrade_it',
    'postgresql://u:p@127.0.0.1:5550/matricula_enrollment_2027_concurrency_it',
    'postgresql://u:p@127.0.0.1:5551/postgres',
    'postgresql://u:p@example.invalid:5551/matricula_enrollment_2027_final_it',
    'postgresql://u:p@127.0.0.1:5551/matricula_enrollment_2027_final_it?schema=public&sslmode=require',
    'postgresql://u:p@127.0.0.1:5551/matricula_enrollment_2027_it?schema=public',
    'postgresql://u:p@127.0.0.1:5551/matricula_student_identity_it?schema=public',
    'postgresql://u:p@127.0.0.1:5551/matricula_enrollment_2027_scope_it?schema=public',
    'postgresql://u:p@127.0.0.1:5552/matricula_enrollment_2027_final_it?schema=public',
  ])('rejects alternate targets and connection parameters', (candidate) => {
    expect(() => enrollment2027IntegrationDatabaseUrl(candidate)).toThrow();
  });

  it('reports failed target checks without exposing connection details', () => {
    const secret = 'never-print-this-password';
    let message = '';
    try {
      enrollment2027IntegrationDatabaseUrl(`postgresql://postgres:${secret}@127.0.0.1:5552/matricula_enrollment_2027_scope_it?schema=private`);
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toContain('schemaIsPublic');
    expect(message).not.toContain(secret);
    expect(message).not.toContain('postgresql://');
  });
});
