import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'prisma/config';
import { assertReplayDatabaseUrl } from './scripts/prisma-replay-target.js';

const configDirectory = dirname(fileURLToPath(import.meta.url));
const migrationsDirectory = resolve(configDirectory, 'prisma/migrations');
const expectedMigrations = [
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

const actualMigrations = readdirSync(migrationsDirectory, {
  withFileTypes: true,
})
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

if (
  actualMigrations.length !== expectedMigrations.length ||
  actualMigrations.some((name, index) => name !== expectedMigrations[index])
) {
  throw new Error(
    'Replay requires exactly the thirteen reviewed migration directories.',
  );
}

const migrationLock = readFileSync(
  resolve(migrationsDirectory, 'migration_lock.toml'),
  'utf8',
);
if (!/^provider\s*=\s*"postgresql"\s*$/m.test(migrationLock)) {
  throw new Error('Replay migration lock must declare PostgreSQL.');
}

const databaseUrl = assertReplayDatabaseUrl(
  process.env.MATRICULA_REPLAY_DATABASE_URL,
);

export default defineConfig({
  schema: resolve(configDirectory, 'prisma/schema.prisma'),
  migrations: { path: migrationsDirectory },
  datasource: { url: databaseUrl },
});
