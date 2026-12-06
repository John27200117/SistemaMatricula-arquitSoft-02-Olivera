import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('historical assessment trigger ambiguity correction', () => {
  const migrationRoot = resolve(process.cwd(), 'prisma/migrations');
  const original = readFileSync(resolve(
    migrationRoot,
    '20261204150000_add_2027_modality_assessment_allocation/migration.sql',
  ), 'utf8');
  const correction = readFileSync(resolve(
    migrationRoot,
    '20261205120000_fix_historical_assessment_trigger_ambiguity/migration.sql',
  ), 'utf8');
  const evidenceGuardCorrection = readFileSync(resolve(
    migrationRoot,
    '20261205130000_fix_historical_disability_assessment_evidence_guard/migration.sql',
  ), 'utf8');
  const enrollmentGuardCorrection = readFileSync(resolve(
    migrationRoot,
    '20261205140000_fix_historical_enrollment_evidence_guard/migration.sql',
  ), 'utf8');
  const integration = readFileSync(resolve(
    process.cwd(),
    'test/enrollment-2027-integrity.postgres.integration.e2e-spec.ts',
  ), 'utf8');

  it('replaces the ambiguous OLD-like table alias without changing the business conditions', () => {
    expect(original).toContain('FROM "ENROLLMENT_REQUEST_ASSESSMENT" old');
    expect(original).toContain('WHERE old."request_id" = NEW."request_id"');
    expect(correction).toContain('CREATE OR REPLACE FUNCTION public.validate_enrollment_request_assessment_reviewer()');
    expect(correction).toContain('FROM "ENROLLMENT_REQUEST_ASSESSMENT" existing_assessment');
    expect(correction).toContain('existing_assessment."request_id" = NEW."request_id"');
    expect(correction).not.toMatch(/\bFROM\s+"ENROLLMENT_REQUEST_ASSESSMENT"\s+old\b/i);
    expect(correction).toContain("NEW.\"result\" NOT IN ('CONFIRMED', 'NOT_CONFIRMED')");
    expect(correction).toContain('FOR UPDATE');
    expect(correction).toContain("r.\"code\" = 'ADMINISTRADOR'");
  });

  it('has an integration regression that executes the historical assessment trigger and rolls it back', () => {
    expect(integration).toContain('historical-assessment trigger regression rollback');
    expect(integration).toContain('classificationScope: \'HISTORICAL_DISABILITY\'');
    expect(integration).toContain('classificationCountAfterRace');
    expect(integration).toContain('assessmentTriggerRegressionRollback');
  });

  it('guards resumptions before writes, reuses append-only reviews and avoids duplicate complementary documents', () => {
    expect(integration).toContain('const fixedHistoryChecks =');
    expect(integration).toContain('if (failedFixedHistoryChecks.length)');
    expect(integration.indexOf('if (failedFixedHistoryChecks.length)')).toBeLessThan(integration.indexOf('await prisma.academicPeriod.create'));
    expect(integration).toContain('Safe resume requires the three existing historical reviews');
    expect(integration).toContain('const nonDisabilityDocumentId = reusableComplementaryDocument!.id');
    expect(integration).toContain('complementaryReviewCountBefore');
    expect(integration).not.toContain('reviews: { none: {} }');
    expect(integration).toContain('authSubject: { startsWith: \'enrollment-2027-admin:\' }');
  });

  it('enables the disability policy for the same empty period used by the concurrent approvals', () => {
    expect(integration).toContain('const enrollmentsBeforeConcurrentApprovals = await prisma.enrollment.count({ where: { periodId } });');
    expect(integration).toContain('await concurrentPolicyUseCase.execute(periodId, adminId);');
    expect(integration).toContain('where: { periodId },\n      select: { enabled: true },');
    expect(integration).toContain('if (!concurrentPolicy.enabled)');
    expect(integration).toContain('if (fulfilledCount !== 2 || rejectedCount !== 1 || !rejectedForClassroomLimit');
    expect(integration).toContain("rejectedReason?.response?.code === 'DISABILITY_CLASSROOM_LIMIT_REACHED'");
    expect(integration).toContain('requests: resultAndPersistence');
    expect(integration).toContain('vacancies: vacancyStates');
  });

  it('allows a fresh, explicitly named isolated PostgreSQL replay target only', () => {
    const integrationTarget = readFileSync(resolve(process.cwd(), 'scripts/enrollment-2027-integration-database-url.ts'), 'utf8');
    expect(integrationTarget).toContain("'5551/matricula_enrollment_2027_final_it'");
    expect(integrationTarget).not.toContain('matricula_enrollment_2027_concurrency_it');
    expect(integrationTarget).not.toContain('matricula_enrollment_2027_upgrade_it');
    expect(integrationTarget).toContain("const EXPECTED_HOST = '127.0.0.1'");
    expect(integrationTarget).toContain('ALLOWED_PORT_DATABASE_PAIRS.has(`${parsed.port}/${parsed.pathname.slice(1)}`)');
    expect(integrationTarget).not.toContain('startsWith(');
  });

  it('preserves the existing INSERT-only validation and append-only UPDATE/DELETE protection', () => {
    expect(original).toContain('CREATE TRIGGER "enrollment_request_assessment_admin_guard"\nBEFORE INSERT ON "ENROLLMENT_REQUEST_ASSESSMENT"');
    expect(original).toContain('CREATE TRIGGER "enrollment_request_assessment_no_update_delete"\nBEFORE UPDATE OR DELETE ON "ENROLLMENT_REQUEST_ASSESSMENT"');
    expect(correction).not.toMatch(/CREATE\s+TRIGGER|DROP\s+TRIGGER|DROP\s+FUNCTION/i);
  });

  it('validates historical classifications against the append-only historical review and exact compatibility', () => {
    expect(evidenceGuardCorrection).toContain('CREATE OR REPLACE FUNCTION public.validate_enrollment_request_assessment_reviewer()');
    expect(evidenceGuardCorrection).toContain('FROM "HISTORICAL_DOCUMENT_EVIDENCE_REVIEW" h');
    expect(evidenceGuardCorrection).toContain('JOIN "HISTORICAL_REQUIREMENT_EVIDENCE_COMPATIBILITY" compatibility');
    expect(evidenceGuardCorrection).toContain('compatibility."evidence_type_code" = latest."evidence_type_code"');
    expect(evidenceGuardCorrection).toContain('d."evidence_type_code" IS NULL');
    expect(evidenceGuardCorrection).toContain('latest."decision" = \'APPROVED\'');
    expect(evidenceGuardCorrection).toContain('d."availability_status" = \'AVAILABLE\'');
    expect(evidenceGuardCorrection).toContain('d."confirmed_at" IS NOT NULL');
    expect(evidenceGuardCorrection).not.toMatch(/CREATE\s+TRIGGER|DROP\s+TRIGGER|DROP\s+FUNCTION/i);
    expect(evidenceGuardCorrection).toContain('FROM "REQUEST_DOCUMENT_REVIEW" dr');
  });

  it('fixes the enrollment update trigger to validate legacy evidence via historical review, while preserving ordinary review for new documents', () => {
    expect(enrollmentGuardCorrection).toContain('CREATE OR REPLACE FUNCTION public.validate_enrollment_disability_assessment()');
    expect(enrollmentGuardCorrection).toContain("IF v_scope = 'HISTORICAL_DISABILITY' THEN");
    expect(enrollmentGuardCorrection).toContain('FROM "HISTORICAL_DOCUMENT_EVIDENCE_REVIEW" h');
    expect(enrollmentGuardCorrection).toContain('JOIN "HISTORICAL_REQUIREMENT_EVIDENCE_COMPATIBILITY" compatibility');
    expect(enrollmentGuardCorrection).toContain('compatibility."evidence_type_code" = latest."evidence_type_code"');
    expect(enrollmentGuardCorrection).toContain('d."evidence_type_code" IS NULL');
    expect(enrollmentGuardCorrection).toContain('d."requirement_set_id" = v_requirement_set_id');
    expect(enrollmentGuardCorrection).toContain('latest."decision" = \'APPROVED\'');
    expect(enrollmentGuardCorrection).toContain('d."availability_status" = \'AVAILABLE\'');
    expect(enrollmentGuardCorrection).toContain('d."confirmed_at" IS NOT NULL');
    expect(enrollmentGuardCorrection).toContain('FROM "REQUEST_DOCUMENT_REVIEW" dr');
    expect(enrollmentGuardCorrection).toContain('v_scope <> \'HISTORICAL_DISABILITY\'');
  });
});
