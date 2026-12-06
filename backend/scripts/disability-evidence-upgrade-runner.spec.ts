import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('historical evidence PostgreSQL upgrade test harness', () => {
  const backend = process.cwd();
  const config = readFileSync(resolve(backend, 'prisma-disability-evidence-upgrade.config.ts'), 'utf8');
  const runner = readFileSync(resolve(backend, 'scripts/run-disability-evidence-upgrade-integration.ps1'), 'utf8');
  const fixture = readFileSync(resolve(backend, 'scripts/prepare-historical-evidence-upgrade-fixture.ts'), 'utf8');
  const integration = readFileSync(resolve(backend, 'test/enrollment-2027-integrity.postgres.integration.e2e-spec.ts'), 'utf8');
  const documentMigration = readFileSync(resolve(backend, 'prisma/migrations/20261202120000_add_document_management/migration.sql'), 'utf8');

  it('uses an exact temporary copy of migrations one through eight and the isolated test URL guard', () => {
    expect(config).toContain("'prisma/.integration-migrations-eight'");
    expect(config).toContain('enrollment2027IntegrationDatabaseUrl');
    expect(config).toContain('exactly the first eight original migration directories');
    expect(config).toContain('original.equals(copied)');
    expect(config).not.toMatch(/dotenv|process\.env\.DIRECT_URL|process\.env\.DATABASE_URL/);
    expect(config).toContain('MATRICULA_ENROLLMENT_2027_UPGRADE_IT_DATABASE_URL');
  });

  it('seeds only after eight successful migrations, then verifies historical NULL values after the upgrade', () => {
    expect(fixture).toContain("mode !== 'verify-after-upgrade' && mode !== 'prepare-post-upgrade-test-fixtures'");
    expect(fixture).toContain('"grade_id", "updated_at"');
    expect(fixture).toContain(', now())`');
    expect(fixture).toContain('await prisma.$transaction(async (tx) => {');
    expect(fixture).toContain('Pre-v9 historical fixture was not completely inserted.');
    expect(fixture).toContain('migrationState.successful !== 8');
    expect(fixture).toContain('migrationState.successful !== 13');
    expect(fixture).toContain('"evidence_type_code" IS NULL');
    expect(fixture).toContain('legacy.nullEvidenceTypes !== 3');
    expect(fixture).toContain('legacy.compatibilityRows !== 3');
  });

  it('orders the upgrade, legacy fixture, all corrective migrations, and PostgreSQL tests safely', () => {
    const firstEightDeploy = runner.indexOf('prisma-disability-evidence-upgrade.config.ts');
    const seed = runner.indexOf('seed-before-v9');
    const finalDeploy = runner.indexOf("'prisma', 'migrate', 'deploy', '--config=prisma-enrollment-2027-integration.config.ts'");
    const verify = runner.indexOf('verify-after-upgrade', finalDeploy);
    const postUpgradeFixtures = runner.indexOf('prepare-post-upgrade-test-fixtures', verify);
    const integrationRun = runner.indexOf("test/enrollment-2027-integrity.postgres.integration.e2e-spec.ts");
    expect(firstEightDeploy).toBeGreaterThan(-1);
    expect(seed).toBeGreaterThan(firstEightDeploy);
    expect(finalDeploy).toBeGreaterThan(seed);
    expect(verify).toBeGreaterThan(finalDeploy);
    expect(postUpgradeFixtures).toBeGreaterThan(verify);
    expect(integrationRun).toBeGreaterThan(postUpgradeFixtures);
    expect(runner).toContain('assert-empty');
    expect(runner).toContain('MATRICULA_ENROLLMENT_2027_UPGRADE_IT_DATABASE_URL');
    expect(runner).toContain("'--runTestsByPath', 'test/enrollment-2027-integrity.postgres.integration.e2e-spec.ts', '--runInBand'");
    expect(runner).not.toContain('matricula_enrollment_2027_it');
    expect(runner).toContain('Refusing cleanup because temporary migration path escaped backend/prisma.');
    expect(runner).not.toMatch(/dotenv|process\.env\.DIRECT_URL|process\.env\.DATABASE_URL|db push|migrate dev/i);
  });

  it('is compatible with Windows PowerShell 5.1 and checks every native command failure', () => {
    expect(runner).not.toContain('$IsWindows');
    expect(runner).toContain("$isWindowsHost = ($env:OS -eq 'Windows_NT')");
    expect(runner).toContain("if ($isWindowsHost) { 'npx.cmd' } else { 'npx' }");
    expect(runner).toContain("if ($isWindowsHost) { 'npm.cmd' } else { 'npm' }");
    expect(runner).toContain('function Invoke-CheckedNativeCommand');
    expect(runner).toContain('$commandExitCode = $LASTEXITCODE');
    expect(runner).toContain('if ($commandExitCode -ne 0)');
    expect(runner).toContain('$global:LASTEXITCODE = 1');
    expect(runner).toContain('throw');
    expect(runner).not.toMatch(/& \$npxCommand|& \$npmCommand/);
  });

  it('uses pre-v9 fixture IDs in the test instead of inserting legacy disability documents after migration nine', () => {
    expect(integration).toContain('HISTORICAL_EVIDENCE_FIXTURE');
    expect(integration).toContain('legacyBeforeReview.every((document) => document.evidenceTypeCode === null)');
    expect(integration).not.toContain('storageKey: `integration/${suffix}/history-${index}.pdf`');
    expect(integration).toContain('uploadIntentId');
  });

  it('supplies every field required by the AVAILABLE metadata check and safely resumes the known partial run', () => {
    expect(documentMigration).toContain('"confirmed_at" IS NOT NULL AND "content_type" IS NOT NULL AND "size_bytes" IS NOT NULL AND "availability_checked_at" IS NOT NULL');
    expect(integration.match(/availabilityCheckedAt: new Date\(\)/g)).toHaveLength(1);
    expect(integration).toContain('existingHistoricalReviews.length !== 0 && existingHistoricalReviews.length !== 3');
    expect(integration).toContain('partial append-only review set; do not delete it');
    expect(integration).toContain('persistedByDocument.get(documentId)');
  });

  it('keeps ordinary document review forbidden for the already approved historical request', () => {
    expect(integration).toContain('Reuse an existing complementary document');
    expect(integration).toContain('must leave its review count unchanged');
    expect(integration).toContain('} })).rejects.toThrow();');
    expect(integration).not.toContain('await prisma.requestDocumentReview.create({ data: {\n      requestDocumentId: nonDisabilityDocumentId');
  });

  it('reports each PostgreSQL classification and activation race result plus persisted state', () => {
    expect(integration).toContain('function summarizeRaceResult(result: PromiseSettledResult<unknown>)');
    expect(integration).toContain('classify1: summarizeRaceResult(historicalRaces[0]!)');
    expect(integration).toContain('classify2: summarizeRaceResult(historicalRaces[1]!)');
    expect(integration).toContain('activatePolicy: summarizeRaceResult(historicalRaces[2]!)');
    expect(integration).toContain('historicalAssessmentCount: classificationCountAfterRace');
    expect(integration).toContain('disabilityPriorityEligible: enrollmentAfterRace.disabilityPriorityEligible');
    expect(integration).toContain('policyEnabled: policyAfterRace.enabled');
  });

  it('distinguishes invalid scopes from valid REQUEST values supplied by the Prisma default', () => {
    expect(integration).toContain("classificationScope: 'UNAUTHORIZED_SCOPE'");
    expect(integration).toContain('Scope REQUEST aplicado por defecto en fixture PostgreSQL.');
    expect(integration).toContain("expect(defaultApplicability.classificationScope).toBe('REQUEST')");
    expect(integration).toContain("expect(defaultCompleteness.classificationScope).toBe('REQUEST')");
  });
});
