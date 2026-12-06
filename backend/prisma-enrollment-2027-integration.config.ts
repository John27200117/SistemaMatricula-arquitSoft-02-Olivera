import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'prisma/config';
import { enrollment2027IntegrationDatabaseUrl } from './scripts/enrollment-2027-integration-database-url.js';

const directory = dirname(fileURLToPath(import.meta.url));
const migrations = resolve(directory, 'prisma/migrations');
const expected = [
  '20261124120000_init',
  '20261125190000_fix_enrollment_vacancy_relation',
  '20261125200000_add_status_action_checks',
  '20261127090000_add_academic_catalog',
  '20261201231532_add_enrollment_applicant',
  '20261202120000_add_document_management',
  '20261203120000_add_normalized_student_document_unique',
  '20261204150000_add_2027_modality_assessment_allocation',
  '20261204170000_add_disability_evidence_compatibility',
  '20261205120000_fix_historical_assessment_trigger_ambiguity',
  '20261205130000_fix_historical_disability_assessment_evidence_guard',
  '20261205140000_fix_historical_enrollment_evidence_guard',
  '20261206120000_guard_assessment_scope_integrity',
];
const actual = readdirSync(migrations, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
if (actual.length !== expected.length || actual.some((name, index) => name !== expected[index])) {
  throw new Error('Integration config requires exactly the thirteen reviewed migration directories.');
}
const lock = readFileSync(resolve(migrations, 'migration_lock.toml'), 'utf8');
if (!/^provider\s*=\s*"postgresql"\s*$/m.test(lock)) throw new Error('Integration config requires PostgreSQL migrations.');

export default defineConfig({
  schema: resolve(directory, 'prisma/schema.prisma'),
  migrations: { path: migrations },
  datasource: { url: enrollment2027IntegrationDatabaseUrl(process.env.MATRICULA_ENROLLMENT_2027_UPGRADE_IT_DATABASE_URL) },
});
