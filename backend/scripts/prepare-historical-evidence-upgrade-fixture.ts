import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { ReviewHistoricalDocumentEvidenceUseCase } from '../src/modules/enrollment/application/review-historical-document-evidence.use-case.js';
import {
  assertEnrollment2027IntegrationDatabase,
  enrollment2027IntegrationDatabaseUrl,
} from './enrollment-2027-integration-database-url.js';
import { HISTORICAL_EVIDENCE_FIXTURE as f } from '../test/fixtures/historical-evidence-upgrade.ids.js';

const mode = process.argv[2];
if (mode !== 'assert-empty' && mode !== 'assert-eight-ready' && mode !== 'seed-before-v9'
  && mode !== 'verify-after-upgrade' && mode !== 'prepare-post-upgrade-test-fixtures') {
  throw new Error('Usage: tsx scripts/prepare-historical-evidence-upgrade-fixture.ts assert-empty|assert-eight-ready|seed-before-v9|verify-after-upgrade|prepare-post-upgrade-test-fixtures');
}

const url = enrollment2027IntegrationDatabaseUrl(
  process.env.MATRICULA_ENROLLMENT_2027_UPGRADE_IT_DATABASE_URL,
);
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const expectedFirstEightMigrations = [
  '20261124120000_init',
  '20261125190000_fix_enrollment_vacancy_relation',
  '20261125200000_add_status_action_checks',
  '20261127090000_add_academic_catalog',
  '20261201231532_add_enrollment_applicant',
  '20261202120000_add_document_management',
  '20261203120000_add_normalized_student_document_unique',
  '20261204150000_add_2027_modality_assessment_allocation',
];

async function main(): Promise<void> {
  await prisma.$connect();
  const [identity] = await prisma.$queryRaw<Array<{ database: string; version: string }>>`
    SELECT current_database() AS database, current_setting('server_version') AS version
  `;
  assertEnrollment2027IntegrationDatabase(identity.database);
  if (!identity.version.startsWith('17.')) {
    throw new Error('Historical evidence upgrade integration requires PostgreSQL 17.');
  }

  if (mode === 'assert-empty') {
    const [state] = await prisma.$queryRaw<Array<{ migrationTable: string | null; appTables: number }>>`
      SELECT to_regclass('public."_prisma_migrations"')::text AS "migrationTable",
             count(*)::int AS "appTables"
      FROM pg_tables
      WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
    `;
    if (state.migrationTable !== null || state.appTables !== 0) {
      throw new Error('Refusing upgrade test: the isolated target is not a new, empty database.');
    }
    return;
  }

  if (mode === 'assert-eight-ready') {
    const [migrationState] = await prisma.$queryRaw<Array<{ total: number; successful: number; rolledBack: number; unfinished: number; names: string[] }>>`
      SELECT count(*)::int AS total,
             count(*) FILTER (WHERE finished_at IS NOT NULL)::int AS successful,
             count(*) FILTER (WHERE rolled_back_at IS NOT NULL)::int AS "rolledBack",
             count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL)::int AS unfinished,
             COALESCE(array_agg(migration_name ORDER BY migration_name) FILTER (WHERE finished_at IS NOT NULL), ARRAY[]::text[]) AS names
      FROM "_prisma_migrations"
    `;
    if (migrationState.total !== 8 || migrationState.successful !== 8
      || migrationState.rolledBack !== 0 || migrationState.unfinished !== 0
      || migrationState.names.join('|') !== expectedFirstEightMigrations.join('|')) {
      throw new Error('The upgrade target must contain exactly eight successful migrations and no failed or ninth migration.');
    }
    const [occupied] = await prisma.$queryRaw<Array<{ count: number }>>`
      SELECT (
        (SELECT count(*) FROM "ROLE" WHERE "id" = ${f.roleId}::uuid) +
        (SELECT count(*) FROM "USER_ACCOUNT" WHERE "id" IN (${f.adminUserId}::uuid, ${f.guardianUserId}::uuid)) +
        (SELECT count(*) FROM "ACADEMIC_PERIOD" WHERE "id" = ${f.periodId}::uuid) +
        (SELECT count(*) FROM "ENROLLMENT_TYPE" WHERE "id" = ${f.enrollmentTypeId}::uuid) +
        (SELECT count(*) FROM "EDUCATION_LEVEL" WHERE "id" = ${f.levelId}::uuid) +
        (SELECT count(*) FROM "GRADE" WHERE "id" = ${f.gradeId}::uuid) +
        (SELECT count(*) FROM "SECTION" WHERE "id" = ${f.sectionId}::uuid) +
        (SELECT count(*) FROM "VACANCY" WHERE "id" = ${f.vacancyId}::uuid) +
        (SELECT count(*) FROM "REQUIREMENT_SET" WHERE "id" = ${f.requirementSetId}::uuid) +
        (SELECT count(*) FROM "REQUIREMENT_SET_ITEM" WHERE "id" IN (${f.disabilityItemId}::uuid, ${f.otherItemId}::uuid)) +
        (SELECT count(*) FROM "STUDENT" WHERE "id" = ${f.studentId}::uuid) +
        (SELECT count(*) FROM "GUARDIAN_STUDENT" WHERE "guardian_user_id" = ${f.guardianUserId}::uuid AND "student_id" = ${f.studentId}::uuid) +
        (SELECT count(*) FROM "ENROLLMENT_REQUEST" WHERE "id" = ${f.requestId}::uuid) +
        (SELECT count(*) FROM "ENROLLMENT" WHERE "id" = ${f.enrollmentId}::uuid) +
        (SELECT count(*) FROM "REQUEST_DOCUMENT" WHERE "id" = ANY(ARRAY[${f.documents[0]}::uuid, ${f.documents[1]}::uuid, ${f.documents[2]}::uuid]))
      )::int AS count
    `;
    if (occupied.count !== 0) {
      throw new Error('Historical fixture identifiers are already present; no fixture rows were written.');
    }
    return;
  }

  if (mode === 'verify-after-upgrade') {
    const [migrationState] = await prisma.$queryRaw<Array<{ total: number; successful: number; rolledBack: number; unfinished: number }>>`
      SELECT count(*)::int AS total,
             count(*) FILTER (WHERE finished_at IS NOT NULL)::int AS successful,
             count(*) FILTER (WHERE rolled_back_at IS NOT NULL)::int AS "rolledBack",
             count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL)::int AS unfinished
      FROM "_prisma_migrations"
    `;
    const [legacy] = await prisma.$queryRaw<Array<{ documents: number; nullEvidenceTypes: number; compatibilityRows: number; assessments: number; unclassified: number; publishedSets: number }>>`
      SELECT
        (SELECT count(*) FROM "REQUEST_DOCUMENT" WHERE "id" = ANY(ARRAY[${f.documents[0]}::uuid, ${f.documents[1]}::uuid, ${f.documents[2]}::uuid]))::int AS documents,
        (SELECT count(*) FROM "REQUEST_DOCUMENT" WHERE "id" = ANY(ARRAY[${f.documents[0]}::uuid, ${f.documents[1]}::uuid, ${f.documents[2]}::uuid]) AND "evidence_type_code" IS NULL)::int AS "nullEvidenceTypes",
        (SELECT count(*) FROM "HISTORICAL_REQUIREMENT_EVIDENCE_COMPATIBILITY" WHERE "requirement_set_id" = ${f.requirementSetId}::uuid AND "requirement_set_item_id" = ${f.disabilityItemId}::uuid)::int AS "compatibilityRows",
        (SELECT count(*) FROM "ENROLLMENT_REQUEST_ASSESSMENT" WHERE "request_id" = ${f.requestId}::uuid)::int AS assessments,
        (SELECT count(*) FROM "ENROLLMENT" WHERE "id" = ${f.enrollmentId}::uuid AND "disability_priority_eligible" IS NULL)::int AS unclassified,
        (SELECT count(*) FROM "REQUIREMENT_SET" WHERE "id" = ${f.requirementSetId}::uuid AND "status" = 'PUBLISHED')::int AS "publishedSets"
    `;
    if (migrationState.total !== 13 || migrationState.successful !== 13
      || migrationState.rolledBack !== 0 || migrationState.unfinished !== 0
      || legacy.documents !== 3 || legacy.nullEvidenceTypes !== 3
      || legacy.compatibilityRows !== 3 || legacy.assessments !== 0
      || legacy.unclassified !== 1 || legacy.publishedSets !== 1) {
      throw new Error('Post-upgrade verification failed; all thirteen migrations must be successful and historical rows must remain unchanged and unclassified.');
    }
    return;
  }

  if (mode === 'prepare-post-upgrade-test-fixtures') {
    const [migrationState] = await prisma.$queryRaw<Array<{ total: number; successful: number; rolledBack: number; unfinished: number }>>`
      SELECT count(*)::int AS total,
             count(*) FILTER (WHERE finished_at IS NOT NULL)::int AS successful,
             count(*) FILTER (WHERE rolled_back_at IS NOT NULL)::int AS "rolledBack",
             count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL)::int AS unfinished
      FROM "_prisma_migrations"
    `;
    if (migrationState.total !== 13 || migrationState.successful !== 13
      || migrationState.rolledBack !== 0 || migrationState.unfinished !== 0) {
      throw new Error(`Post-upgrade fixture preparation requires thirteen successful migrations: ${JSON.stringify(migrationState)}`);
    }

    const [request, policy] = await Promise.all([
      prisma.enrollmentRequest.findUnique({
        where: { id: f.requestId },
        select: { id: true, status: true, requirementSetId: true, enrollment: { select: { disabilityPriorityEligible: true } } },
      }),
      prisma.disabilityPriorityPolicy.findUnique({ where: { periodId: f.periodId }, select: { enabled: true } }),
    ]);
    const documents = await prisma.requestDocument.findMany({
      where: { id: { in: [...f.documents] } },
      select: {
        id: true, requestId: true, requirementSetId: true, requirementSetItemId: true,
        evidenceTypeCode: true, confirmedAt: true, availabilityStatus: true, availabilityCheckedAt: true,
        nextVersion: { select: { id: true } },
      },
    });
    const compatibility = await prisma.historicalRequirementEvidenceCompatibility.findMany({
      where: { requirementSetId: f.requirementSetId, requirementSetItemId: f.disabilityItemId },
      select: { evidenceTypeCode: true },
    });
    const assessments = await prisma.enrollmentRequestAssessment.count({ where: { requestId: f.requestId } });
    const expectedEvidenceTypes = ['IPRESS_DISABILITY_CERTIFICATE', 'AUTHORIZED_HEALTH_CERTIFICATE', 'CONADIS_DISABILITY_CARD'] as const;
    const checks = {
      requestApproved: request?.status === 'APROBADA',
      requestUsesFixtureSet: request?.requirementSetId === f.requirementSetId,
      enrollmentExistsAndUnclassified: request?.enrollment?.disabilityPriorityEligible === null,
      policyExistsAndDisabled: policy?.enabled === false,
      threeLegacyDocumentsPresent: documents.length === 3,
      legacyDocumentsRemainNullAvailableCurrent: documents.length === 3 && f.documents.every((id, index) => {
        const document = documents.find((entry) => entry.id === id);
        return document?.requestId === f.requestId
          && document.requirementSetId === f.requirementSetId
          && document.requirementSetItemId === f.disabilityItemId
          && document.evidenceTypeCode === null
          && document.confirmedAt !== null
          && document.availabilityStatus === 'AVAILABLE'
          && document.availabilityCheckedAt !== null
          && document.nextVersion === null;
      }),
      compatibilityHasThreeAlternatives: compatibility.map((row) => row.evidenceTypeCode).sort().join('|') === [...expectedEvidenceTypes].sort().join('|'),
      noPriorAssessment: assessments === 0,
    };
    const failedChecks = Object.entries(checks).filter(([, passed]) => !passed).map(([name]) => name);
    if (failedChecks.length) {
      throw new Error(`Post-upgrade fixture preflight failed; no review or document fixtures were added. Failed checks: ${failedChecks.join(', ')}. Details: ${JSON.stringify({ checks, migrationState, documentCount: documents.length, compatibilityTypes: compatibility.map((row) => row.evidenceTypeCode), assessments })}`);
    }

    const reviewUseCase = new ReviewHistoricalDocumentEvidenceUseCase(prisma as any);
    const existingReviews = await prisma.historicalDocumentEvidenceReview.findMany({
      where: { requestId: f.requestId },
      select: { id: true, requestDocumentId: true, evidenceTypeCode: true, decision: true, reviewerUserId: true },
    });
    const unexpectedReviews = existingReviews.filter((review) => !f.documents.includes(review.requestDocumentId as typeof f.documents[number]));
    if (unexpectedReviews.length || existingReviews.length > 3) {
      throw new Error('Historical review fixture contains unexpected or duplicate rows; append-only records were left untouched.');
    }
    let createdReviewCount = 0;
    for (const [index, documentId] of f.documents.entries()) {
      const matching = existingReviews.filter((review) => review.requestDocumentId === documentId);
      if (matching.length > 1) throw new Error('A legacy document has duplicate append-only reviews; no rows were changed.');
      const review = matching[0];
      if (review) {
        const reviewerIsAdmin = await prisma.userRole.findFirst({
          where: { userId: review.reviewerUserId, role: { code: 'ADMINISTRADOR' } },
          select: { userId: true },
        });
        if (review.decision !== 'APPROVED' || review.evidenceTypeCode !== expectedEvidenceTypes[index] || !reviewerIsAdmin) {
          throw new Error(`Existing historical review for fixture document ${index + 1} is inconsistent; append-only data was left untouched.`);
        }
        continue;
      }
      await reviewUseCase.execute(f.requestId, documentId, f.adminUserId, {
        evidenceTypeCode: expectedEvidenceTypes[index],
        decision: 'APPROVED',
        justification: 'Evidencia ficticia revisada para integración local.',
      });
      createdReviewCount += 1;
    }

    let complementary = await prisma.requestDocument.findFirst({
      where: { requestId: f.requestId, requirementSetId: f.requirementSetId, requirementSetItemId: f.otherItemId },
      orderBy: [{ uploadedAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    let createdComplementaryDocument = false;
    if (!complementary) {
      const idCollision = await prisma.requestDocument.findUnique({ where: { id: f.complementaryDocumentId }, select: { id: true } });
      if (idCollision) throw new Error('The stable complementary-document fixture ID is occupied by an unrelated record; no document was added.');
      await prisma.requestDocument.create({
        data: {
          id: f.complementaryDocumentId,
          requestId: f.requestId,
          requirementSetId: f.requirementSetId,
          requirementSetItemId: f.otherItemId,
          storageKey: 'upgrade-fixture/complementary-metadata-only.pdf',
          version: 1,
          versionSeriesId: f.complementaryVersionSeriesId,
          contentType: 'application/pdf',
          sizeBytes: 633n,
          availabilityStatus: 'UNKNOWN',
          uploadedByUserId: f.guardianUserId,
        },
      });
      createdComplementaryDocument = true;
      complementary = { id: f.complementaryDocumentId };
    }

    const finalReviews = await prisma.historicalDocumentEvidenceReview.count({ where: { requestId: f.requestId } });
    if (finalReviews !== 3 || !complementary) {
      throw new Error(`Post-upgrade fixture verification failed: reviews=${finalReviews}, complementaryDocument=${Boolean(complementary)}.`);
    }
    process.stdout.write(`Post-upgrade fixtures ready: three historical reviews verified; ${createdReviewCount} created; complementary metadata fixture ${createdComplementaryDocument ? 'created' : 'reused'}.\n`);
    return;
  }

  const [migrationState] = await prisma.$queryRaw<Array<{ total: number; successful: number; rolledBack: number; unfinished: number; names: string[] }>>`
    SELECT count(*)::int AS total,
           count(*) FILTER (WHERE finished_at IS NOT NULL)::int AS successful,
           count(*) FILTER (WHERE rolled_back_at IS NOT NULL)::int AS "rolledBack",
           count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL)::int AS unfinished,
           COALESCE(array_agg(migration_name ORDER BY migration_name) FILTER (WHERE finished_at IS NOT NULL), ARRAY[]::text[]) AS names
    FROM "_prisma_migrations"
  `;
  if (migrationState.total !== 8 || migrationState.successful !== 8
    || migrationState.rolledBack !== 0 || migrationState.unfinished !== 0
    || migrationState.names.join('|') !== expectedFirstEightMigrations.join('|')) {
    throw new Error('Refusing legacy fixture insertion: exactly eight successful migrations are required.');
  }
  const [occupied] = await prisma.$queryRaw<Array<{ count: number }>>`
    SELECT (
      (SELECT count(*) FROM "ROLE" WHERE "id" = ${f.roleId}::uuid) +
      (SELECT count(*) FROM "USER_ACCOUNT" WHERE "id" IN (${f.adminUserId}::uuid, ${f.guardianUserId}::uuid)) +
      (SELECT count(*) FROM "ACADEMIC_PERIOD" WHERE "id" = ${f.periodId}::uuid) +
      (SELECT count(*) FROM "ENROLLMENT_TYPE" WHERE "id" = ${f.enrollmentTypeId}::uuid) +
      (SELECT count(*) FROM "EDUCATION_LEVEL" WHERE "id" = ${f.levelId}::uuid) +
      (SELECT count(*) FROM "GRADE" WHERE "id" = ${f.gradeId}::uuid) +
      (SELECT count(*) FROM "SECTION" WHERE "id" = ${f.sectionId}::uuid) +
      (SELECT count(*) FROM "VACANCY" WHERE "id" = ${f.vacancyId}::uuid) +
      (SELECT count(*) FROM "REQUIREMENT_SET" WHERE "id" = ${f.requirementSetId}::uuid) +
      (SELECT count(*) FROM "REQUIREMENT_SET_ITEM" WHERE "id" IN (${f.disabilityItemId}::uuid, ${f.otherItemId}::uuid)) +
      (SELECT count(*) FROM "STUDENT" WHERE "id" = ${f.studentId}::uuid) +
      (SELECT count(*) FROM "GUARDIAN_STUDENT" WHERE "guardian_user_id" = ${f.guardianUserId}::uuid AND "student_id" = ${f.studentId}::uuid) +
      (SELECT count(*) FROM "ENROLLMENT_REQUEST" WHERE "id" = ${f.requestId}::uuid) +
      (SELECT count(*) FROM "ENROLLMENT" WHERE "id" = ${f.enrollmentId}::uuid) +
      (SELECT count(*) FROM "REQUEST_DOCUMENT" WHERE "id" = ANY(ARRAY[${f.documents[0]}::uuid, ${f.documents[1]}::uuid, ${f.documents[2]}::uuid]))
    )::int AS count
  `;
  if (occupied.count !== 0) throw new Error('Refusing to reuse historical fixture identifiers. Use a new isolated database.');

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`INSERT INTO "ROLE" ("id", "code", "display_name") VALUES (${f.roleId}::uuid, 'ADMINISTRADOR', 'Administrador de fixture aislado')`;
    await tx.$executeRaw`INSERT INTO "USER_ACCOUNT" ("id", "auth_subject", "updated_at") VALUES
      (${f.adminUserId}::uuid, 'upgrade-fixture-admin-v8', now()),
      (${f.guardianUserId}::uuid, 'upgrade-fixture-guardian-v8', now())`;
    await tx.$executeRaw`INSERT INTO "USER_ROLE" ("user_id", "role_id") VALUES (${f.adminUserId}::uuid, ${f.roleId}::uuid)`;
    await tx.$executeRaw`INSERT INTO "ACADEMIC_PERIOD" ("id", "academic_year") VALUES (${f.periodId}::uuid, 2027)`;
    await tx.$executeRaw`INSERT INTO "ENROLLMENT_TYPE" ("id", "code", "display_name", "is_active") VALUES (${f.enrollmentTypeId}::uuid, 'RATIFICACION', 'Ratificación fixture histórico', false)`;
    await tx.$executeRaw`INSERT INTO "EDUCATION_LEVEL" ("id", "code", "display_name", "sort_order") VALUES (${f.levelId}::uuid, 'UPGRADE-FIXTURE', 'Nivel fixture', 9901)`;
    await tx.$executeRaw`INSERT INTO "GRADE" ("id", "education_level_id", "display_name", "sort_order") VALUES (${f.gradeId}::uuid, ${f.levelId}::uuid, 'Grado fixture', 9901)`;
    await tx.$executeRaw`INSERT INTO "SECTION" ("id", "grade_id", "display_name") VALUES (${f.sectionId}::uuid, ${f.gradeId}::uuid, 'Sección fixture')`;
    await tx.$executeRaw`INSERT INTO "VACANCY" ("id", "period_id", "grade_id", "section_id", "capacity", "occupied_count", "updated_at")
      VALUES (${f.vacancyId}::uuid, ${f.periodId}::uuid, ${f.gradeId}::uuid, ${f.sectionId}::uuid, 5, 1, now())`;
    await tx.$executeRaw`INSERT INTO "REQUIREMENT_SET" ("id", "enrollment_type_id", "enrollment_type_label_snapshot", "academic_period_id", "version_no", "status")
      VALUES (${f.requirementSetId}::uuid, ${f.enrollmentTypeId}::uuid, 'Ratificación fixture histórico', ${f.periodId}::uuid, 9901, 'DRAFT')`;
    await tx.$executeRaw`INSERT INTO "REQUIREMENT_SET_ITEM" ("id", "requirement_set_id", "code", "name", "description", "is_required", "display_order") VALUES
      (${f.disabilityItemId}::uuid, ${f.requirementSetId}::uuid, 'DISABILITY_EVIDENCE', 'Evidencia de discapacidad fixture', 'Fixture histórica creada antes de la migración nueve.', false, 1),
      (${f.otherItemId}::uuid, ${f.requirementSetId}::uuid, 'OTHER_EVIDENCE', 'Otro requisito fixture', null, false, 2)`;
    await tx.$executeRaw`UPDATE "REQUIREMENT_SET" SET "status" = 'PUBLISHED', "published_at" = now() WHERE "id" = ${f.requirementSetId}::uuid`;
    await tx.$executeRaw`INSERT INTO "STUDENT" ("id", "document_type", "document_number", "updated_at") VALUES
      (${f.studentId}::uuid, 'FIXTURE', 'HISTORICAL-UPGRADE-2027', now())`;
    await tx.$executeRaw`INSERT INTO "GUARDIAN_STUDENT" ("guardian_user_id", "student_id") VALUES (${f.guardianUserId}::uuid, ${f.studentId}::uuid)`;
    await tx.$executeRaw`INSERT INTO "ENROLLMENT_REQUEST" ("id", "student_id", "submitted_by_user_id", "vacancy_id", "period_id", "requirement_set_id", "status", "request_kind", "grade_id", "updated_at")
      VALUES (${f.requestId}::uuid, ${f.studentId}::uuid, ${f.guardianUserId}::uuid, ${f.vacancyId}::uuid, ${f.periodId}::uuid, ${f.requirementSetId}::uuid, 'APROBADA', 'RATIFICATION', ${f.gradeId}::uuid, now())`;
    await tx.$executeRaw`INSERT INTO "ENROLLMENT" ("id", "request_id", "student_id", "period_id", "vacancy_id", "grade_id", "disability_priority_eligible", "approved_at")
      VALUES (${f.enrollmentId}::uuid, ${f.requestId}::uuid, ${f.studentId}::uuid, ${f.periodId}::uuid, ${f.vacancyId}::uuid, ${f.gradeId}::uuid, null, now())`;
    for (const [index, documentId] of f.documents.entries()) {
      await tx.$executeRaw`INSERT INTO "REQUEST_DOCUMENT"
        ("id", "request_id", "requirement_set_id", "requirement_set_item_id", "storage_key", "version", "content_type", "size_bytes", "availability_status", "availability_checked_at", "confirmed_at", "uploaded_by_user_id")
        VALUES (${documentId}::uuid, ${f.requestId}::uuid, ${f.requirementSetId}::uuid, ${f.disabilityItemId}::uuid,
          ${`upgrade-fixture/historical-${index}.pdf`}, 1, 'application/pdf', 633, 'AVAILABLE', now(), now(), ${f.guardianUserId}::uuid)`;
    }
    const [legacy] = await tx.$queryRaw<Array<{ count: number; unknownAvailability: number }>>`
      SELECT count(*)::int AS count,
             count(*) FILTER (WHERE "availability_status" = 'UNKNOWN')::int AS "unknownAvailability"
      FROM "REQUEST_DOCUMENT" WHERE "id" = ANY(ARRAY[${f.documents[0]}::uuid, ${f.documents[1]}::uuid, ${f.documents[2]}::uuid])
    `;
    if (legacy.count !== 3 || legacy.unknownAvailability !== 0) {
      throw new Error('Pre-v9 historical fixture was not completely inserted.');
    }
  });
}

main()
  .catch((error: unknown) => {
    const safeMessage = error instanceof Error ? error.message : 'unknown failure';
    process.stderr.write(`Historical evidence fixture preparation failed: ${safeMessage}\n`);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
