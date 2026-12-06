import { assertEnrollment2027IntegrationDatabase, enrollment2027IntegrationDatabaseUrl } from './enrollment-2027-integration-database-url.js';

const url = 'postgresql://integration:local-only@127.0.0.1:5551/matricula_enrollment_2027_final_it?schema=public';

describe('enrollment 2027 PostgreSQL integration target', () => {
  it('accepts only the explicitly allowlisted loopback isolated databases', () => {
    expect(enrollment2027IntegrationDatabaseUrl(url)).toBe(url);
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
  ])('rejects alternate targets and connection parameters', (candidate) => {
    expect(() => enrollment2027IntegrationDatabaseUrl(candidate)).toThrow();
  });
});
