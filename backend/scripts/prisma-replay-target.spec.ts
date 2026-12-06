import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertReplayDatabaseUrl,
  REPLAY_DATABASE_ENV,
} from './prisma-replay-target.js';

const goodUrl =
  'postgresql://replay_user:temporary-random-secret@127.0.0.1:5547/matricula_migration_replay_it?schema=public';

describe('assertReplayDatabaseUrl', () => {
  it('accepts the exact disposable replay destination', () => {
    expect(assertReplayDatabaseUrl(goodUrl)).toBe(goodUrl);
  });

  it.each([
    undefined,
    '',
    ' postgres://replay_user:secret@127.0.0.1:5547/matricula_migration_replay_it?schema=public',
    'postgres://replay_user:secret@localhost:5547/matricula_migration_replay_it?schema=public',
    'postgres://replay_user:secret@127.0.0.1:5432/matricula_migration_replay_it?schema=public',
    'postgres://replay_user:secret@127.0.0.1:5547/other_db?schema=public',
    'postgres://replay_user:secret@127.0.0.1:5547/postgres?schema=public',
    'postgres://other_user:secret@127.0.0.1:5547/matricula_migration_replay_it?schema=public',
    'postgres://replay_user@127.0.0.1:5547/matricula_migration_replay_it?schema=public',
    'postgres://replay_user:secret@127.0.0.1:5547/matricula_migration_replay_it?schema=public&host=example.com',
    'postgres://replay_user:secret@127.0.0.1:5547/matricula_migration_replay_it?schema=public#fragment',
    'https://replay_user:secret@127.0.0.1:5547/matricula_migration_replay_it?schema=public',
  ])('rejects an unsafe or malformed destination', (candidate) => {
    expect(() => assertReplayDatabaseUrl(candidate)).toThrow(
      new RegExp(REPLAY_DATABASE_ENV),
    );
    expect(() => assertReplayDatabaseUrl(candidate)).toThrow(
      'matricula_migration_replay_it',
    );
  });

  it('does not include a supplied password in validation errors', () => {
    const secret = 'never-print-this-secret';
    let caught: unknown;
    try {
      assertReplayDatabaseUrl(
        `postgres://replay_user:${secret}@127.0.0.1:5432/matricula_migration_replay_it?schema=public`,
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).not.toContain(secret);
  });
});

describe('Prisma replay command isolation', () => {
  const backendDirectory = process.cwd();
  const config = readFileSync(
    resolve(backendDirectory, 'prisma-replay.config.ts'),
    'utf8',
  );
  const runner = readFileSync(
    resolve(backendDirectory, 'scripts/prisma-replay.ps1'),
    'utf8',
  );

  it('does not import dotenv and points only to the original migrations', () => {
    expect(config).not.toMatch(/dotenv/i);
    expect(config).toContain("'prisma/migrations'");
    expect(config).toContain('20261203120000_add_normalized_student_document_unique');
    expect(config).toContain('20261204170000_add_disability_evidence_compatibility');
    expect(config).toContain('20261205120000_fix_historical_assessment_trigger_ambiguity');
    expect(config).toContain('20261205130000_fix_historical_disability_assessment_evidence_guard');
    expect(config).toContain('20261205140000_fix_historical_enrollment_evidence_guard');
    expect(config).toContain('20261206120000_guard_assessment_scope_integrity');
    expect(config).toContain('MATRICULA_REPLAY_DATABASE_URL');
    expect(config).not.toMatch(/process\.env\.DATABASE_URL\b/);
  });

  it('finds exactly the thirteen reviewed migration directories in order', () => {
    const migrationNames = readdirSync(
      resolve(backendDirectory, 'prisma/migrations'),
      { withFileTypes: true },
    )
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    expect(migrationNames).toEqual([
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
    ]);
  });

  it('checks the loaded config before executing and pins every Prisma command', () => {
    expect(runner).toContain('$prismaCli validate --config=prisma-replay.config.ts');
    expect(runner).toContain('$prismaCli migrate $Action --config=prisma-replay.config.ts');
    expect(runner).toContain('Loaded Prisma config from');
    expect(runner).toContain('not yet been applied|pending migrations');
    expect(runner).toContain('listsEveryExpectedMigration');
    expect(runner).toContain('throw');
    expect(runner).not.toMatch(/dotenv|npx\.cmd|db push|migrate dev/i);
  });
});
