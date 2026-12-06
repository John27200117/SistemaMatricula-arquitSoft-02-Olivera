import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'prisma/config';
import { enrollment2027IntegrationDatabaseUrl } from './scripts/enrollment-2027-integration-database-url.js';

const directory = dirname(fileURLToPath(import.meta.url));
const originalMigrations = resolve(directory, 'prisma/migrations');
const upgradeMigrations = resolve(directory, 'prisma/.integration-migrations-eight');
const expected = [
  '20261124120000_init',
  '20261125190000_fix_enrollment_vacancy_relation',
  '20261125200000_add_status_action_checks',
  '20261127090000_add_academic_catalog',
  '20261201231532_add_enrollment_applicant',
  '20261202120000_add_document_management',
  '20261203120000_add_normalized_student_document_unique',
  '20261204150000_add_2027_modality_assessment_allocation',
];
const actual = readdirSync(upgradeMigrations, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
if (actual.length !== expected.length || actual.some((name, index) => name !== expected[index])) {
  throw new Error('Upgrade replay requires exactly the first eight original migration directories.');
}
for (const name of expected) {
  const original = readFileSync(resolve(originalMigrations, name, 'migration.sql'));
  const copied = readFileSync(resolve(upgradeMigrations, name, 'migration.sql'));
  if (!original.equals(copied)) throw new Error('The temporary eight-migration copy differs from an original migration.');
}
const lock = readFileSync(resolve(upgradeMigrations, 'migration_lock.toml'), 'utf8');
if (!/^provider\s*=\s*"postgresql"\s*$/m.test(lock)) {
  throw new Error('Upgrade replay migration lock must declare PostgreSQL.');
}

export default defineConfig({
  schema: resolve(directory, 'prisma/schema.prisma'),
  migrations: { path: upgradeMigrations },
  datasource: {
    url: enrollment2027IntegrationDatabaseUrl(
      process.env.MATRICULA_ENROLLMENT_2027_UPGRADE_IT_DATABASE_URL,
    ),
  },
});
