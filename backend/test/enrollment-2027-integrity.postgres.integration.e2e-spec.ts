import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { ApproveEnrollmentRequestUseCase } from '../src/modules/enrollment/application/approve-enrollment-request.use-case.js';
import { ActivateDisabilityPriorityPolicyUseCase } from '../src/modules/enrollment/application/activate-disability-priority-policy.use-case.js';
import { ClassifyHistoricalDisabilityUseCase } from '../src/modules/enrollment/application/classify-historical-disability.use-case.js';
import { ReviewHistoricalDocumentEvidenceUseCase } from '../src/modules/enrollment/application/review-historical-document-evidence.use-case.js';
import { HISTORICAL_EVIDENCE_FIXTURE } from './fixtures/historical-evidence-upgrade.ids.js';
import {
  assertEnrollment2027IntegrationDatabase,
  enrollment2027IntegrationDatabaseUrl,
} from '../scripts/enrollment-2027-integration-database-url.js';

const enabled = process.env.RUN_ENROLLMENT_2027_PG_INTEGRATION === '1';
const integrationIt = enabled ? it : it.skip;

function summarizeRaceResult(result: PromiseSettledResult<unknown>) {
  if (result.status === 'fulfilled') return { status: result.status };
  const error = result.reason as {
    name?: unknown;
    message?: unknown;
    stack?: unknown;
    code?: unknown;
    status?: unknown;
    meta?: unknown;
    response?: unknown;
    cause?: unknown;
    getStatus?: () => number;
  };
  let httpStatus = error?.status;
  try { if (typeof error?.getStatus === 'function') httpStatus = error.getStatus(); } catch { /* not an HTTP exception */ }
  return {
    status: result.status,
    error: {
      name: error?.name,
      message: error?.message,
      stack: error?.stack,
      code: error?.code,
      meta: error?.meta,
      httpStatus,
      response: error?.response,
      cause: error?.cause,
    },
  };
}

describe('2027 modality, administrative evidence and classroom concurrency (PostgreSQL 17)', () => {
  let clients: PrismaClient[] = [];
  let prisma: PrismaClient;

  beforeAll(async () => {
    if (!enabled) return;
    const url = enrollment2027IntegrationDatabaseUrl(process.env.MATRICULA_ENROLLMENT_2027_UPGRADE_IT_DATABASE_URL);
    clients = [0, 1, 2].map(() => new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) }));
    prisma = clients[0]!;
    await Promise.all(clients.map((client) => client.$connect()));
    const [identity] = await prisma.$queryRaw<Array<{ database: string; serverVersion: string }>>`
      SELECT current_database() AS database, current_setting('server_version') AS "serverVersion"
    `;
    assertEnrollment2027IntegrationDatabase(identity.database);
    if (!identity.serverVersion.startsWith('17.')) throw new Error('This integration suite requires PostgreSQL 17.');
    const [migrations] = await prisma.$queryRaw<Array<{ count: number; failed: number }>>`
      SELECT count(*) FILTER (WHERE finished_at IS NOT NULL)::int AS count,
             count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL)::int AS failed
      FROM "_prisma_migrations"
    `;
    if (migrations.count !== 13 || migrations.failed !== 0) throw new Error('The isolated integration database must have all thirteen migrations and no failed migration.');
  }, 30_000);

  afterAll(async () => { await Promise.all(clients.map((client) => client.$disconnect())); });

  integrationIt('serializes three concurrent approvals at two per classroom and rolls back a failed transfer approval', async () => {
    const suffix = crypto.randomUUID();
    const historyGuardianId = HISTORICAL_EVIDENCE_FIXTURE.guardianUserId;
    const historyAdminId = HISTORICAL_EVIDENCE_FIXTURE.adminUserId;
    const historyRequestId = HISTORICAL_EVIDENCE_FIXTURE.requestId;
    const historyPeriodId = HISTORICAL_EVIDENCE_FIXTURE.periodId;
    const historicalRequirementSetId = HISTORICAL_EVIDENCE_FIXTURE.requirementSetId;
    const historicalDisabilityItemId = HISTORICAL_EVIDENCE_FIXTURE.disabilityItemId;
    const historicalOtherItemId = HISTORICAL_EVIDENCE_FIXTURE.otherItemId;
    const disabilityAlternatives = ['IPRESS_DISABILITY_CERTIFICATE', 'AUTHORIZED_HEALTH_CERTIFICATE', 'CONADIS_DISABILITY_CARD'] as const;

    // Fail closed before creating random fixtures if a previous successful run
    // already consumed the fixed historical classification state.
    const fixedRequest = await prisma.enrollmentRequest.findUnique({
      where: { id: historyRequestId },
      select: { status: true, requirementSetId: true, enrollment: { select: { id: true, disabilityPriorityEligible: true } } },
    });
    const fixedAssessments = await prisma.enrollmentRequestAssessment.count({
      where: { requestId: historyRequestId, classificationScope: 'HISTORICAL_DISABILITY' },
    });
    const fixedPolicy = await prisma.disabilityPriorityPolicy.findUnique({ where: { periodId: historyPeriodId }, select: { enabled: true } });
    const fixedDocuments = await prisma.requestDocument.findMany({
      where: { id: { in: [...HISTORICAL_EVIDENCE_FIXTURE.documents] } },
      select: {
        id: true, requestId: true, requirementSetId: true, requirementSetItemId: true, evidenceTypeCode: true,
        confirmedAt: true, availabilityStatus: true, availabilityCheckedAt: true, nextVersion: { select: { id: true } },
      },
    });
    const fixedHistoricalReviews = await prisma.historicalDocumentEvidenceReview.findMany({
      where: { requestId: historyRequestId },
      select: { requestDocumentId: true, evidenceTypeCode: true, decision: true, reviewerUserId: true },
    });
    const fixedCompatibility = await prisma.historicalRequirementEvidenceCompatibility.findMany({
      where: { requirementSetId: historicalRequirementSetId, requirementSetItemId: historicalDisabilityItemId },
      select: { evidenceTypeCode: true },
    });
    const reusableComplementaryDocument = await prisma.requestDocument.findFirst({
      where: {
        requestId: historyRequestId,
        requirementSetId: historicalRequirementSetId,
        requirementSetItemId: historicalOtherItemId,
      },
      orderBy: [{ uploadedAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    const historicalReviewerIds = [...new Set(fixedHistoricalReviews.map((review) => review.reviewerUserId))];
    const adminReviewers = historicalReviewerIds.length ? await prisma.userRole.findMany({
      where: { userId: { in: historicalReviewerIds }, role: { code: 'ADMINISTRADOR' } },
      select: { userId: true },
    }) : [];
    const adminReviewerIds = new Set(adminReviewers.map((reviewer) => reviewer.userId));
    const fixedReviewByDocument = new Map(fixedHistoricalReviews.map((review) => [review.requestDocumentId, review]));
    const fixedHistoryChecks = {
      requestApproved: fixedRequest?.status === 'APROBADA',
      requestRequirementSetMatches: fixedRequest?.requirementSetId === historicalRequirementSetId,
      enrollmentUnclassified: fixedRequest?.enrollment?.disabilityPriorityEligible === null,
      noHistoricalClassification: fixedAssessments === 0,
      policyDisabled: fixedPolicy?.enabled === false,
      allThreeLegacyDocumentsPresent: fixedDocuments.length === 3,
      legacyDocumentsValid: fixedDocuments.length === 3 && fixedDocuments.every((document) => document.requestId === historyRequestId
        && document.requirementSetId === historicalRequirementSetId
        && document.requirementSetItemId === historicalDisabilityItemId
        && document.evidenceTypeCode === null
        && document.confirmedAt !== null
        && document.availabilityStatus === 'AVAILABLE'
        && document.availabilityCheckedAt !== null
        && document.nextVersion === null),
      exactlyThreeHistoricalReviews: fixedHistoricalReviews.length === 3,
      compatibilityHasAllAlternatives: fixedCompatibility.map((row) => row.evidenceTypeCode).sort().join('|') === [...disabilityAlternatives].sort().join('|'),
      reviewsMatchDocumentsAndAreApprovedByAdministrators: fixedHistoricalReviews.length === 3 && HISTORICAL_EVIDENCE_FIXTURE.documents.every((documentId, index) => {
        const review = fixedReviewByDocument.get(documentId);
        return review?.decision === 'APPROVED'
          && review.evidenceTypeCode === disabilityAlternatives[index]
          && adminReviewerIds.has(review.reviewerUserId)
          && fixedCompatibility.some((entry) => entry.evidenceTypeCode === review.evidenceTypeCode);
      }),
      complementaryDocumentAvailable: reusableComplementaryDocument !== null,
    };
    const failedFixedHistoryChecks = Object.entries(fixedHistoryChecks).filter(([, passed]) => !passed).map(([name]) => name);
    if (failedFixedHistoryChecks.length) {
      throw new Error(`Safe resume preflight failed before random test fixtures were written. Failed checks: ${failedFixedHistoryChecks.join(', ')}. Counts: ${JSON.stringify({ historicalAssessments: fixedAssessments, documents: fixedDocuments.length, historicalReviews: fixedHistoricalReviews.length, compatibilityAlternatives: fixedCompatibility.length, adminReviewers: adminReviewerIds.size, complementaryDocuments: Number(reusableComplementaryDocument !== null) })}`);
    }

    const periodId = crypto.randomUUID();
    const levelId = crypto.randomUUID();
    const gradeId = crypto.randomUUID();
    const sectionId = crypto.randomUUID();
    const vacancyId = crypto.randomUUID();
    const setId = crypto.randomUUID();
    const itemId = crypto.randomUUID();
    const otherItemId = crypto.randomUUID();

    const existingFixtureAdmin = await prisma.userAccount.findFirst({
      where: {
        authSubject: { startsWith: 'enrollment-2027-admin:' },
        userRoles: { some: { role: { code: 'ADMINISTRADOR' } } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    const adminId = existingFixtureAdmin?.id ?? crypto.randomUUID();
    const adminRole = await prisma.role.upsert({
      where: { code: 'ADMINISTRADOR' },
      create: { id: crypto.randomUUID(), code: 'ADMINISTRADOR', displayName: 'Administrador de integración' },
      update: {}, select: { id: true },
    });
    if (!existingFixtureAdmin) {
      await prisma.userAccount.create({ data: { id: adminId, authSubject: `enrollment-2027-admin:${suffix}` } });
      await prisma.userRole.create({ data: { userId: adminId, roleId: adminRole.id } });
    }
    await prisma.academicPeriod.create({ data: { id: periodId, academicYear: 2027 } });
    await prisma.educationLevel.create({ data: { id: levelId, code: `IT-${suffix}`, displayName: 'Nivel temporal', sortOrder: 9000 } });
    await prisma.grade.create({ data: { id: gradeId, educationLevelId: levelId, displayName: 'Grado temporal', sortOrder: 1 } });
    await prisma.section.create({ data: { id: sectionId, gradeId, displayName: `A-${suffix}` } });
    const type = await prisma.enrollmentType.upsert({
      where: { code: 'RATIFICACION' },
      create: { id: crypto.randomUUID(), code: 'RATIFICACION', displayName: 'Ratificación de integración', isActive: false },
      update: {}, select: { id: true },
    });
    await prisma.requirementSet.create({ data: {
      id: setId, enrollmentTypeId: type.id, enrollmentTypeLabelSnapshot: 'Ratificación de integración',
      academicPeriodId: periodId, versionNo: 1, status: 'DRAFT',
    } });
    await prisma.requirementSetItem.create({ data: {
      id: itemId, requirementSetId: setId, code: 'DISABILITY_EVIDENCE', name: 'Evidencia temporal',
      isRequired: false, displayOrder: 1,
    } });
    await prisma.requirementSetItem.create({ data: {
      id: otherItemId, requirementSetId: setId, code: 'BIRTH_CERTIFICATE', name: 'Partida temporal',
      isRequired: false, displayOrder: 2,
    } });
    await prisma.requirementSetItemEvidenceType.createMany({ data: disabilityAlternatives.map((evidenceTypeCode) => ({
      requirementSetItemId: itemId, requirementSetId: setId, evidenceTypeCode,
    })) });
    await expect(prisma.$transaction(async (tx) => {
      await tx.requirementSet.update({ where: { id: setId }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
      await tx.$executeRaw`TRUNCATE TABLE "REQUIREMENT_SET_ITEM_EVIDENCE_TYPE"`;
    })).rejects.toThrow();
    expect(await prisma.requirementSetItemEvidenceType.count({ where: { requirementSetItemId: itemId } })).toBe(3);
    await prisma.requirementSet.update({ where: { id: setId }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
    await prisma.historicalRequirementEvidenceCompatibility.createMany({ data: disabilityAlternatives.map((evidenceTypeCode) => ({
      requirementSetItemId: itemId, requirementSetId: setId, evidenceTypeCode,
    })) });
    await prisma.vacancy.create({ data: { id: vacancyId, periodId, gradeId, sectionId, capacity: 10, occupiedCount: 0 } });
    const historySectionId = crypto.randomUUID();
    const historyVacancyId = crypto.randomUUID();
    await prisma.section.create({ data: { id: historySectionId, gradeId, displayName: `H-${suffix}` } });
    await prisma.vacancy.create({ data: { id: historyVacancyId, periodId, gradeId, sectionId: historySectionId, capacity: 10, occupiedCount: 0 } });

    const approvalVacancyIds = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    await Promise.all(approvalVacancyIds.map((id) => prisma.vacancy.create({
      data: { id, periodId, gradeId, sectionId, capacity: 10, occupiedCount: 0 },
    })));

    const prepareEligibleRequest = async (index: number, requestVacancyId: string) => {
      const guardianId = crypto.randomUUID();
      const studentId = crypto.randomUUID();
      const requestId = crypto.randomUUID();
      const documentId = crypto.randomUUID();
      await prisma.userAccount.create({ data: { id: guardianId, authSubject: `enrollment-2027-guardian-${index}:${suffix}` } });
      await prisma.student.create({ data: { id: studentId, documentType: 'IT', documentNumber: `${suffix}-${index}` } });
      await prisma.guardianStudent.create({ data: { guardianUserId: guardianId, studentId } });
      await prisma.enrollmentRequest.create({ data: {
        id: requestId, requestKind: 'RATIFICATION', studentId, submittedByUserId: guardianId,
        vacancyId: requestVacancyId, gradeId, periodId, requirementSetId: setId, status: 'EN_REVISION',
      } });
      const uploadIntentId = crypto.randomUUID();
      const versionSeriesId = crypto.randomUUID();
      const storageKey = `integration/${suffix}/${index}.pdf`;
      await prisma.documentUploadIntent.create({ data: {
        id: uploadIntentId, requestId, requirementSetId: setId, requirementSetItemId: itemId,
        evidenceTypeCode: disabilityAlternatives[index % disabilityAlternatives.length],
        requestedByUserId: guardianId, storageKey, fileExtension: 'pdf',
        declaredContentType: 'application/pdf', declaredSizeBytes: 633n,
        versionSeriesId, expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      } });
      await prisma.requestDocument.create({ data: {
        id: documentId, requestId, requirementSetId: setId, requirementSetItemId: itemId,
        evidenceTypeCode: disabilityAlternatives[index % disabilityAlternatives.length],
        storageKey, version: 1, versionSeriesId, uploadIntentId,
        contentType: 'application/pdf', sizeBytes: 633n, availabilityStatus: 'AVAILABLE',
        confirmedAt: new Date(), availabilityCheckedAt: new Date(), uploadedByUserId: guardianId,
      } });
      await prisma.requestDocumentReview.create({ data: {
        requestDocumentId: documentId, reviewerUserId: adminId, decision: 'APPROVED',
        verifiedEvidenceTypeCode: disabilityAlternatives[index % disabilityAlternatives.length], comment: 'Evidencia ficticia de integración.',
      } });
      await prisma.enrollmentRequestAssessment.create({ data: {
        requestId, requirementSetId: setId, requirementSetItemId: itemId, evidenceDocumentId: documentId,
        assessmentType: 'PRIORITY', criterionCode: 'DISABILITY', result: 'CONFIRMED',
        evidenceReviewed: 'Evidencia temporal comprobada en prueba aislada.', reviewerUserId: adminId,
      } });
      return { requestId, studentId, periodId, vacancyId: requestVacancyId, gradeId };
    };

    const historyEnrollmentId = (await prisma.enrollment.findUniqueOrThrow({
      where: { requestId: historyRequestId }, select: { id: true },
    })).id;
    const historyDocumentId = HISTORICAL_EVIDENCE_FIXTURE.documents[0];
    const nonDisabilityDocumentId = reusableComplementaryDocument!.id;
    const legacyBeforeReview = await prisma.requestDocument.findMany({
      where: { id: { in: [...HISTORICAL_EVIDENCE_FIXTURE.documents] } },
      orderBy: { id: 'asc' },
      select: {
        id: true, requestId: true, requirementSetId: true, requirementSetItemId: true, evidenceTypeCode: true,
        storageKey: true, confirmedAt: true, availabilityStatus: true, availabilityCheckedAt: true,
        supersedesDocumentId: true,
      },
    });
    expect(legacyBeforeReview).toHaveLength(3);
    expect(legacyBeforeReview.every((document) => document.evidenceTypeCode === null)).toBe(true);
    expect(legacyBeforeReview.every((document) => document.requestId === historyRequestId
      && document.requirementSetId === historicalRequirementSetId
      && document.requirementSetItemId === historicalDisabilityItemId)).toBe(true);
    expect(legacyBeforeReview.every((document) => document.confirmedAt !== null
      && document.availabilityStatus === 'AVAILABLE'
      && document.availabilityCheckedAt !== null
      && document.supersedesDocumentId === null)).toBe(true);
    const legacyRequest = await prisma.enrollmentRequest.findUniqueOrThrow({
      where: { id: historyRequestId },
      select: { status: true, enrollment: { select: { disabilityPriorityEligible: true } } },
    });
    expect(legacyRequest.status).toBe('APROBADA');
    expect(legacyRequest.enrollment?.disabilityPriorityEligible).toBeNull();
    const existingHistoricalReviews = await prisma.historicalDocumentEvidenceReview.findMany({
      where: { requestId: historyRequestId },
      select: { id: true, requestDocumentId: true, evidenceTypeCode: true, decision: true, reviewerUserId: true },
    });
    if (existingHistoricalReviews.length !== 0 && existingHistoricalReviews.length !== 3) {
      throw new Error('Historical fixture has a partial append-only review set; do not delete it. Use a fresh isolated database.');
    }
    const historicalReviewUseCase = new ReviewHistoricalDocumentEvidenceUseCase(prisma as any);
    if (existingHistoricalReviews.length !== 3) {
      throw new Error('Safe resume requires the three existing historical reviews and will not create or duplicate append-only reviews.');
    }
    const persistedHistoricalReviews = await prisma.historicalDocumentEvidenceReview.findMany({
      where: { requestId: historyRequestId },
      select: { id: true, requestDocumentId: true, evidenceTypeCode: true, decision: true, reviewerUserId: true },
    });
    const persistedByDocument = new Map(persistedHistoricalReviews.map((review) => [review.requestDocumentId, review]));
    const persistedReviewerRoles = await prisma.userRole.findMany({
      where: { userId: { in: [...new Set(persistedHistoricalReviews.map((review) => review.reviewerUserId))] }, role: { code: 'ADMINISTRADOR' } },
      select: { userId: true },
    });
    const persistedAdminReviewerIds = new Set(persistedReviewerRoles.map((row) => row.userId));
    const compatibleHistoricalTypes = await prisma.historicalRequirementEvidenceCompatibility.findMany({
      where: { requirementSetId: historicalRequirementSetId, requirementSetItemId: historicalDisabilityItemId },
      select: { evidenceTypeCode: true },
      orderBy: { evidenceTypeCode: 'asc' },
    });
    expect(compatibleHistoricalTypes.map((entry) => entry.evidenceTypeCode).sort()).toEqual([...disabilityAlternatives].sort());
    const historicalReviewIds = HISTORICAL_EVIDENCE_FIXTURE.documents.map((documentId, index) => {
      const review = persistedByDocument.get(documentId);
      const originalDocument = legacyBeforeReview.find((document) => document.id === documentId);
      if (!review || !originalDocument || originalDocument.evidenceTypeCode !== null
        || !compatibleHistoricalTypes.some((entry) => entry.evidenceTypeCode === review.evidenceTypeCode)
        || review.evidenceTypeCode !== disabilityAlternatives[index]
        || review.decision !== 'APPROVED' || !persistedAdminReviewerIds.has(review.reviewerUserId)) {
        throw new Error('Existing historical reviews do not match the expected fixture; use a fresh isolated database.');
      }
      return review.id;
    });
    // Valid legacy evidence must pass both BEFORE INSERT guards. The deliberate
    // throw verifies the guard result while rolling back the assessment itself.
    const assessmentTriggerRegressionRollback = 'historical-assessment trigger regression rollback';
    await expect(prisma.$transaction(async (tx) => {
      await tx.enrollmentRequestAssessment.create({ data: {
        requestId: historyRequestId,
        requirementSetId: historicalRequirementSetId,
        requirementSetItemId: null,
        evidenceDocumentId: historyDocumentId,
        assessmentType: 'PRIORITY',
        classificationScope: 'HISTORICAL_DISABILITY',
        criterionCode: 'DISABILITY',
        result: 'CONFIRMED',
        evidenceReviewed: 'Regresión SQL temporal de clasificación histórica.',
        reviewerUserId: historyAdminId,
      } });
      throw new Error(assessmentTriggerRegressionRollback);
    })).rejects.toThrow(assessmentTriggerRegressionRollback);
    expect(await prisma.enrollmentRequestAssessment.count({ where: { requestId: historyRequestId, classificationScope: 'HISTORICAL_DISABILITY' } })).toBe(0);
    expect((await prisma.enrollment.findUniqueOrThrow({ where: { id: historyEnrollmentId }, select: { disabilityPriorityEligible: true } })).disabilityPriorityEligible).toBeNull();
    expect(await prisma.requestDocument.findMany({
      where: { id: { in: [...HISTORICAL_EVIDENCE_FIXTURE.documents] } },
      orderBy: { id: 'asc' },
      select: {
        id: true, requestId: true, requirementSetId: true, requirementSetItemId: true, evidenceTypeCode: true,
        storageKey: true, confirmedAt: true, availabilityStatus: true, availabilityCheckedAt: true,
        supersedesDocumentId: true,
      },
    })).toEqual(legacyBeforeReview);
    expect((await prisma.requirementSet.findUniqueOrThrow({
      where: { id: historicalRequirementSetId }, select: { status: true, publishedAt: true },
    })).status).toBe('PUBLISHED');
    expect(await prisma.enrollmentRequestAssessment.count({ where: { requestId: historyRequestId } })).toBe(0);
    expect((await prisma.enrollment.findUniqueOrThrow({ where: { requestId: historyRequestId } })).disabilityPriorityEligible).toBeNull();
    await expect(historicalReviewUseCase.execute(historyRequestId, historyDocumentId, historyGuardianId, {
      evidenceTypeCode: disabilityAlternatives[0], decision: 'APPROVED', justification: 'Acceso indebido de fixture.',
    } as any)).rejects.toBeInstanceOf(ForbiddenException);
    expect(await prisma.historicalDocumentEvidenceReview.count({ where: { requestDocumentId: historyDocumentId } })).toBe(1);
    await expect(prisma.historicalDocumentEvidenceReview.create({ data: {
      requestDocumentId: historyDocumentId, requestId: historyRequestId, requirementSetId: historicalRequirementSetId,
      requirementSetItemId: historicalDisabilityItemId, evidenceTypeCode: 'UNAUTHORIZED_TYPE', decision: 'APPROVED',
      justification: 'Intento no autorizado.', reviewerUserId: historyAdminId,
    } })).rejects.toThrow();
    expect(await prisma.historicalDocumentEvidenceReview.count({ where: { requestId: historyRequestId } })).toBe(3);
    await expect(prisma.$transaction(async (tx) => {
      await tx.historicalDocumentEvidenceReview.create({ data: {
        requestDocumentId: historyDocumentId, requestId: historyRequestId, requirementSetId: historicalRequirementSetId,
        requirementSetItemId: historicalDisabilityItemId, evidenceTypeCode: disabilityAlternatives[0], decision: 'OBSERVED',
        justification: 'Registro temporal que debe revertirse por rollback.', reviewerUserId: historyAdminId,
      } });
      throw new Error('intentional isolated test rollback');
    })).rejects.toThrow('intentional isolated test rollback');
    expect(await prisma.historicalDocumentEvidenceReview.count({ where: { requestId: historyRequestId } })).toBe(3);
    expect((await prisma.enrollment.findUniqueOrThrow({ where: { requestId: historyRequestId } })).disabilityPriorityEligible).toBeNull();
    await expect(prisma.historicalDocumentEvidenceReview.update({ where: { id: historicalReviewIds[0] }, data: { decision: 'OBSERVED' } })).rejects.toThrow();
    await expect(prisma.historicalDocumentEvidenceReview.delete({ where: { id: historicalReviewIds[0] } })).rejects.toThrow();
    await expect(prisma.$executeRaw`TRUNCATE TABLE "HISTORICAL_DOCUMENT_EVIDENCE_REVIEW"`).rejects.toThrow();
    expect(await prisma.historicalDocumentEvidenceReview.count({ where: { requestId: historyRequestId } })).toBe(3);
    // Reuse an existing complementary document. The upgrade runner creates
    // one only when absent, with a stable ID. Existing review history is
    // allowed; the rejected operation must leave its review count unchanged.
    // This document also proves another requirement cannot classify disability.
    const complementaryReviewCountBefore = await prisma.requestDocumentReview.count({ where: { requestDocumentId: nonDisabilityDocumentId } });
    await expect(prisma.requestDocumentReview.create({ data: {
      requestDocumentId: nonDisabilityDocumentId, reviewerUserId: historyAdminId, decision: 'APPROVED', comment: 'Documento no asociado a discapacidad.',
    } })).rejects.toThrow();
    expect(await prisma.requestDocumentReview.count({ where: { requestDocumentId: nonDisabilityDocumentId } })).toBe(complementaryReviewCountBefore);

    const activateHistoricalPolicy = new ActivateDisabilityPriorityPolicyUseCase(prisma as any);
    await expect(activateHistoricalPolicy.execute(historyPeriodId, historyAdminId)).rejects.toThrow(ConflictException);
    expect((await prisma.disabilityPriorityPolicy.findUnique({ where: { periodId: historyPeriodId } }))?.enabled).toBe(false);

    const historicalEnrollment = await prisma.enrollment.findFirstOrThrow({ where: { requestId: historyRequestId }, select: { id: true } });
    const historicalClassifier = new ClassifyHistoricalDisabilityUseCase(prisma as any);
    const historicalClassificationsBefore = await prisma.enrollmentRequestAssessment.count({ where: { requestId: historyRequestId, classificationScope: 'HISTORICAL_DISABILITY' } });
    // Invalid evidence is rejected by the application and again by SQL when
    // callers attempt to bypass the use case and insert an assessment directly.
    await expect(historicalClassifier.execute(historicalEnrollment.id, adminId, {
      result: 'CONFIRMED', evidenceDocumentId: nonDisabilityDocumentId, evidenceReviewed: 'Documento revisado.',
    })).rejects.toThrow(ConflictException);
    await expect(prisma.enrollmentRequestAssessment.create({ data: {
      requestId: historyRequestId, requirementSetId: historicalRequirementSetId, assessmentType: 'PRIORITY', criterionCode: 'DISABILITY',
      result: 'CONFIRMED', classificationScope: 'HISTORICAL_DISABILITY', evidenceDocumentId: nonDisabilityDocumentId,
      evidenceReviewed: 'Intento directo con documento no habilitado.', reviewerUserId: historyAdminId,
    } })).rejects.toThrow();
    await expect(historicalClassifier.execute(historicalEnrollment.id, adminId, {
      result: 'CONFIRMED', evidenceDocumentId: crypto.randomUUID(), evidenceReviewed: 'Documento aprobado revisado.',
    })).rejects.toThrow(ConflictException);
    expect(await prisma.enrollmentRequestAssessment.count({ where: { requestId: historyRequestId, classificationScope: 'HISTORICAL_DISABILITY' } })).toBe(historicalClassificationsBefore);

    const historicalRaces = await Promise.allSettled([
      ...[0, 1].map((index) => new ClassifyHistoricalDisabilityUseCase(clients[index] as any).execute(
        historicalEnrollment.id, historyAdminId,
        { result: 'CONFIRMED', evidenceDocumentId: historyDocumentId, evidenceReviewed: 'Documento institucional aprobado revisado.' },
      )),
      new ActivateDisabilityPriorityPolicyUseCase(clients[2] as any).execute(historyPeriodId, historyAdminId),
    ]);
    const [classificationCountAfterRace, enrollmentAfterRace, policyAfterRace] = await Promise.all([
      prisma.enrollmentRequestAssessment.count({ where: { requestId: historyRequestId, classificationScope: 'HISTORICAL_DISABILITY' } }),
      prisma.enrollment.findUniqueOrThrow({ where: { id: historicalEnrollment.id }, select: { disabilityPriorityEligible: true } }),
      prisma.disabilityPriorityPolicy.findUniqueOrThrow({ where: { periodId: historyPeriodId }, select: { enabled: true } }),
    ]);
    const classificationResults = historicalRaces.slice(0, 2);
    const successfulClassifications = classificationResults.filter((result) => result.status === 'fulfilled').length;
    const rejectedClassifications = classificationResults.filter((result) => result.status === 'rejected').length;
    const activationRace = historicalRaces[2]!;
    let activationHttpStatus: unknown;
    if (activationRace.status === 'rejected') {
      const activationError = activationRace.reason as { status?: unknown; getStatus?: () => number };
      activationHttpStatus = activationError.status;
      try { if (typeof activationError.getStatus === 'function') activationHttpStatus = activationError.getStatus(); } catch { /* not an HTTP exception */ }
    }
    const activationOutcomeValid = activationRace.status === 'fulfilled'
      ? policyAfterRace.enabled
      : activationHttpStatus === 409 && !policyAfterRace.enabled;
    if (successfulClassifications !== 1 || rejectedClassifications !== 1
      || classificationCountAfterRace !== 1 || enrollmentAfterRace.disabilityPriorityEligible !== true
      || !activationOutcomeValid
      || (policyAfterRace.enabled && await prisma.enrollment.count({ where: { periodId: historyPeriodId, disabilityPriorityEligible: null } }) !== 0)) {
      throw new Error(`Historical classification/policy race failed: ${JSON.stringify({
        classify1: summarizeRaceResult(historicalRaces[0]!),
        classify2: summarizeRaceResult(historicalRaces[1]!),
        activatePolicy: summarizeRaceResult(historicalRaces[2]!),
        persisted: {
          historicalAssessmentCount: classificationCountAfterRace,
          disabilityPriorityEligible: enrollmentAfterRace.disabilityPriorityEligible,
          policyEnabled: policyAfterRace.enabled,
        },
      })}`);
    }
    expect((await prisma.enrollmentRequest.findUniqueOrThrow({ where: { id: historyRequestId }, select: { status: true } })).status).toBe('APROBADA');
    const unclassifiedAfterRace = await prisma.enrollment.count({ where: { periodId: historyPeriodId, disabilityPriorityEligible: null } });
    if (policyAfterRace.enabled) expect(unclassifiedAfterRace).toBe(0);
    await expect(historicalClassifier.execute(historicalEnrollment.id, adminId, {
      result: 'NOT_CONFIRMED', evidenceReviewed: 'Intento de segunda clasificación.',
    })).rejects.toThrow(ConflictException);

    const unassignedRequest = await prepareEligibleRequest(99, approvalVacancyIds[0]!);
    expect(await prisma.enrollment.count({ where: { requestId: unassignedRequest.requestId } })).toBe(0);

    // Valid request-scope assessments remain accepted after tightening the
    // SQL scope check. Both records use an open request and an actual item.
    const scopeAssessmentCountBefore = await prisma.enrollmentRequestAssessment.count({ where: { requestId: unassignedRequest.requestId } });
    await prisma.enrollmentRequestAssessment.create({ data: {
      requestId: unassignedRequest.requestId, requirementSetId: setId, requirementSetItemId: otherItemId,
      assessmentType: 'REQUIREMENT_APPLICABILITY', criterionCode: 'ITEM_APPLICABILITY', result: 'APPLIES',
      classificationScope: 'REQUEST', evidenceReviewed: 'Aplicabilidad comprobada en fixture PostgreSQL.', reviewerUserId: adminId,
    } });
    await prisma.enrollmentRequestAssessment.create({ data: {
      requestId: unassignedRequest.requestId, requirementSetId: setId, requirementSetItemId: otherItemId,
      assessmentType: 'REQUIREMENT_COMPLETENESS', criterionCode: 'EVIDENCE_COMPLETE', result: 'COMPLETE',
      classificationScope: 'REQUEST', evidenceReviewed: 'Completitud comprobada en fixture PostgreSQL.', reviewerUserId: adminId,
    } });
    const defaultApplicability = await prisma.enrollmentRequestAssessment.create({ data: {
      requestId: unassignedRequest.requestId, requirementSetId: setId, requirementSetItemId: otherItemId,
      assessmentType: 'REQUIREMENT_APPLICABILITY', criterionCode: 'ITEM_APPLICABILITY', result: 'NOT_APPLICABLE',
      evidenceReviewed: 'Scope REQUEST aplicado por defecto en fixture PostgreSQL.', reviewerUserId: adminId,
    } });
    const defaultCompleteness = await prisma.enrollmentRequestAssessment.create({ data: {
      requestId: unassignedRequest.requestId, requirementSetId: setId, requirementSetItemId: otherItemId,
      assessmentType: 'REQUIREMENT_COMPLETENESS', criterionCode: 'EVIDENCE_COMPLETE', result: 'INCOMPLETE',
      evidenceReviewed: 'Scope REQUEST aplicado por defecto en fixture PostgreSQL.', reviewerUserId: adminId,
    } });
    expect(defaultApplicability.classificationScope).toBe('REQUEST');
    expect(defaultCompleteness.classificationScope).toBe('REQUEST');
    expect(await prisma.enrollmentRequestAssessment.count({ where: { requestId: unassignedRequest.requestId } }))
      .toBe(scopeAssessmentCountBefore + 4);

    const rejectedScopeWrites = [
      { assessmentType: 'REQUIREMENT_APPLICABILITY', criterionCode: 'ITEM_APPLICABILITY', result: 'APPLIES', classificationScope: 'UNAUTHORIZED_SCOPE' },
      { assessmentType: 'REQUIREMENT_COMPLETENESS', criterionCode: 'EVIDENCE_COMPLETE', result: 'COMPLETE', classificationScope: 'UNAUTHORIZED_SCOPE' },
      { assessmentType: 'REQUIREMENT_APPLICABILITY', criterionCode: 'ITEM_APPLICABILITY', result: 'APPLIES', classificationScope: 'HISTORICAL_DISABILITY' },
      { assessmentType: 'UNKNOWN_ASSESSMENT', criterionCode: 'UNKNOWN_CRITERION', result: 'UNKNOWN_RESULT' },
    ];
    for (const candidate of rejectedScopeWrites) {
      await expect(prisma.enrollmentRequestAssessment.create({ data: {
        requestId: unassignedRequest.requestId, requirementSetId: setId, requirementSetItemId: otherItemId,
        ...candidate, evidenceReviewed: 'Intento inválido de alcance en prueba PostgreSQL.', reviewerUserId: adminId,
      } as any })).rejects.toThrow();
    }
    expect(await prisma.enrollmentRequestAssessment.count({ where: { requestId: unassignedRequest.requestId } }))
      .toBe(scopeAssessmentCountBefore + 4);

    const [historicalIndex] = await prisma.$queryRaw<Array<{ isUnique: boolean; predicate: string | null }>>`
      SELECT index_metadata.indisunique AS "isUnique",
             pg_get_expr(index_metadata.indpred, index_metadata.indrelid) AS predicate
      FROM pg_index index_metadata
      JOIN pg_class index_relation ON index_relation.oid = index_metadata.indexrelid
      JOIN pg_namespace index_schema ON index_schema.oid = index_relation.relnamespace
      WHERE index_schema.nspname = 'public'
        AND index_relation.relname = 'enrollment_request_assessment_historical_disability_once_uq'
    `;
    expect(historicalIndex?.isUnique).toBe(true);
    expect(historicalIndex?.predicate).toContain('HISTORICAL_DISABILITY');

    await expect(prisma.requestDocument.create({ data: {
      requestId: unassignedRequest.requestId, requirementSetId: setId, requirementSetItemId: itemId,
      evidenceTypeCode: null, storageKey: `integration/${suffix}/missing-evidence-type.pdf`,
      version: 1, versionSeriesId: crypto.randomUUID(), contentType: 'application/pdf',
      sizeBytes: 633n, availabilityStatus: 'UNKNOWN',
    } })).rejects.toThrow();

    const finalAssessment = await prisma.enrollmentRequestAssessment.findFirstOrThrow({ where: { requestId: historyRequestId, classificationScope: 'HISTORICAL_DISABILITY' } });
    await expect(prisma.enrollmentRequestAssessment.create({ data: {
      requestId: historyRequestId, requirementSetId: historicalRequirementSetId,
      assessmentType: 'PRIORITY', criterionCode: 'DISABILITY', result: 'NOT_CONFIRMED',
      classificationScope: 'HISTORICAL_DISABILITY', evidenceReviewed: 'Intento duplicado para comprobar unicidad histórica.',
      reviewerUserId: historyAdminId,
    } })).rejects.toThrow();
    expect(await prisma.enrollmentRequestAssessment.count({ where: { requestId: historyRequestId, classificationScope: 'HISTORICAL_DISABILITY' } })).toBe(1);
    await expect(prisma.enrollmentRequestAssessment.update({ where: { id: finalAssessment.id }, data: { result: 'NOT_CONFIRMED' } })).rejects.toThrow();
    await expect(prisma.enrollmentRequestAssessment.delete({ where: { id: finalAssessment.id } })).rejects.toThrow();
    expect(await prisma.enrollmentRequestAssessment.count({ where: { requestId: historyRequestId, classificationScope: 'HISTORICAL_DISABILITY' } })).toBe(1);
    if (!policyAfterRace.enabled) {
      await expect(activateHistoricalPolicy.execute(historyPeriodId, historyAdminId)).resolves.toMatchObject({ enabled: true, enabledByUserId: historyAdminId });
    }
    expect((await prisma.disabilityPriorityPolicy.findUniqueOrThrow({ where: { periodId: historyPeriodId } })).enabled).toBe(true);

    const one = await prepareEligibleRequest(1, approvalVacancyIds[0]!);
    const two = await prepareEligibleRequest(2, approvalVacancyIds[1]!);
    const three = await prepareEligibleRequest(3, approvalVacancyIds[2]!);
    const enrollmentsBeforeConcurrentApprovals = await prisma.enrollment.count({ where: { periodId } });
    if (enrollmentsBeforeConcurrentApprovals !== 0) {
      throw new Error(`Concurrent classroom fixture must start without enrollments in its period; found ${enrollmentsBeforeConcurrentApprovals}.`);
    }
    const concurrentPolicyUseCase = new ActivateDisabilityPriorityPolicyUseCase(prisma as any);
    await concurrentPolicyUseCase.execute(periodId, adminId);
    const concurrentPolicy = await prisma.disabilityPriorityPolicy.findUniqueOrThrow({
      where: { periodId },
      select: { enabled: true },
    });
    if (!concurrentPolicy.enabled) {
      throw new Error('The disability policy for the concurrent approval period was not enabled.');
    }

    const approvalClients = [clients[0]!, clients[1]!, clients[2]!];
    // Three real application approvals use independent PostgreSQL transactions
    // and distinct vacancies in the same classroom. The policy must be enabled
    // for this exact period so both the use case and PostgreSQL trigger enforce
    // the two-enrollment limit.
    const results = await Promise.allSettled([
      ...[one, two, three].map((request, index) => new ApproveEnrollmentRequestUseCase(approvalClients[index] as any)
        .execute(request.requestId, { actorUserId: adminId }, { assignedVacancyId: request.vacancyId })),
    ]);
    const [requestStates, enrollmentRows, vacancyStates, classroomCount] = await Promise.all([
      prisma.enrollmentRequest.findMany({
        where: { id: { in: [one.requestId, two.requestId, three.requestId] } },
        select: { id: true, status: true, enrollment: { select: { id: true, disabilityPriorityEligible: true } } },
      }),
      prisma.enrollment.findMany({
        where: { requestId: { in: [one.requestId, two.requestId, three.requestId] } },
        select: { requestId: true, vacancyId: true, disabilityPriorityEligible: true },
      }),
      prisma.vacancy.findMany({
        where: { id: { in: [...approvalVacancyIds] } },
        select: { id: true, sectionId: true, capacity: true, occupiedCount: true },
      }),
      prisma.enrollment.count({ where: {
        periodId, disabilityPriorityEligible: true, vacancy: { sectionId },
      } }),
    ]);
    const fulfilledCount = results.filter((result) => result.status === 'fulfilled').length;
    const rejectedCount = results.filter((result) => result.status === 'rejected').length;
    const rejectedIndex = results.findIndex((result) => result.status === 'rejected');
    const rejectedResult = rejectedIndex < 0 ? undefined : results[rejectedIndex];
    const rejectedReason = rejectedResult?.status === 'rejected' ? rejectedResult.reason as {
      response?: { code?: unknown };
      code?: unknown;
      message?: unknown;
      meta?: { code?: unknown };
    } : undefined;
    const rejectedForClassroomLimit = rejectedReason?.response?.code === 'DISABILITY_CLASSROOM_LIMIT_REACHED'
      || (rejectedReason?.meta?.code === '23514'
        && String(rejectedReason.message ?? '').includes('at most two disability-priority enrollments'));
    const requestStateById = new Map(requestStates.map((request) => [request.id, request]));
    const resultAndPersistence = [one, two, three].map((request, index) => ({
      requestId: request.requestId,
      vacancyId: request.vacancyId,
      outcome: summarizeRaceResult(results[index]!),
      persisted: requestStateById.get(request.requestId),
      vacancy: vacancyStates.find((vacancy) => vacancy.id === request.vacancyId),
      enrollment: enrollmentRows.find((enrollment) => enrollment.requestId === request.requestId),
    }));
    const stateIsConsistent = resultAndPersistence.every((entry) => {
      if (entry.outcome.status === 'fulfilled') {
        return entry.persisted?.status === 'APROBADA'
          && entry.persisted.enrollment?.disabilityPriorityEligible === true
          && entry.enrollment?.disabilityPriorityEligible === true
          && entry.vacancy?.occupiedCount === 1;
      }
      return entry.persisted?.status === 'EN_REVISION'
        && entry.persisted.enrollment === null
        && entry.enrollment === undefined
        && entry.vacancy?.occupiedCount === 0;
    });
    if (fulfilledCount !== 2 || rejectedCount !== 1 || !rejectedForClassroomLimit
      || classroomCount !== 2 || enrollmentRows.length !== 2 || !stateIsConsistent) {
      throw new Error(`Concurrent classroom approval assertion failed: ${JSON.stringify({
        policyEnabledForPeriod: concurrentPolicy.enabled,
        enrollmentsBeforeApprovals: enrollmentsBeforeConcurrentApprovals,
        expected: { fulfilled: 2, rejected: 1, rejectionCode: 'DISABILITY_CLASSROOM_LIMIT_REACHED', classroomCount: 2 },
        actual: { fulfilled: fulfilledCount, rejected: rejectedCount, rejectedForClassroomLimit, classroomCount, enrollmentCount: enrollmentRows.length },
        requests: resultAndPersistence,
        allResults: results.map(summarizeRaceResult),
        vacancies: vacancyStates,
      })}`);
    }

    // An invalid final audit actor forces a real FK failure after student,
    // request, vacancy, and enrollment writes; the encompassing transaction
    // must restore every affected table.
    const transferType = await prisma.enrollmentType.upsert({
      where: { code: 'TRASLADO' },
      create: { id: crypto.randomUUID(), code: 'TRASLADO', displayName: 'Traslado de prueba', isActive: false },
      update: {}, select: { id: true },
    });
    const transferSetId = crypto.randomUUID();
    const transferItemId = crypto.randomUUID();
    const transferVacancyId = crypto.randomUUID();
    const transferGuardianId = crypto.randomUUID();
    const transferRequestId = crypto.randomUUID();
    const missingActorId = crypto.randomUUID();
    const transferDocumentNumber = `${suffix}-rollback`;
    await prisma.requirementSet.create({ data: {
      id: transferSetId, enrollmentTypeId: transferType.id, enrollmentTypeLabelSnapshot: 'Traslado de prueba',
      academicPeriodId: periodId, versionNo: 1, status: 'DRAFT',
    } });
    await prisma.requirementSetItem.create({ data: {
      id: transferItemId, requirementSetId: transferSetId, code: 'TRANSFER_REVIEW_TEST',
      name: 'Fixture temporal de revisión', isRequired: false, displayOrder: 1,
    } });
    await prisma.requirementSet.update({ where: { id: transferSetId }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
    await prisma.vacancy.create({ data: {
      id: transferVacancyId, periodId, gradeId, sectionId, capacity: 5, occupiedCount: 0,
    } });
    await prisma.userAccount.create({ data: { id: transferGuardianId, authSubject: `enrollment-2027-transfer:${suffix}` } });
    await prisma.enrollmentRequest.create({ data: {
      id: transferRequestId, requestKind: 'TRANSFER', studentId: null, submittedByUserId: transferGuardianId,
      vacancyId: transferVacancyId, gradeId, transferOriginInstitution: 'Institucion ficticia de prueba',
      periodId, requirementSetId: transferSetId, status: 'EN_REVISION',
    } });
    await prisma.enrollmentRequestApplicant.create({ data: {
      requestId: transferRequestId,
      submittedData: {
        givenNames: 'Postulante de prueba', paternalSurname: 'Ficticio', birthDate: '2015-06-01',
        identityDocuments: [{ documentType: 'IT', documentNumber: transferDocumentNumber }],
      },
    } });
    for (const criterionCode of ['PREVIOUS_GRADE_APPROVED', 'NO_COURSES_PENDING']) {
      await prisma.enrollmentRequestAssessment.create({ data: {
        requestId: transferRequestId, requirementSetId: transferSetId, assessmentType: 'TRANSFER_ELIGIBILITY',
        criterionCode, result: 'CONFIRMED', evidenceReviewed: 'Verificacion administrativa ficticia de prueba.', reviewerUserId: adminId,
      } });
    }
    await prisma.enrollmentRequestAssessment.create({ data: {
      requestId: transferRequestId, requirementSetId: transferSetId, assessmentType: 'PRIORITY',
      criterionCode: 'DISABILITY', result: 'NOT_CONFIRMED',
      evidenceReviewed: 'No se confirmó este criterio en la fixture de rollback.', reviewerUserId: adminId,
    } });

    const approveUseCase = new ApproveEnrollmentRequestUseCase(prisma as any);
    await expect(approveUseCase.execute(transferRequestId, { actorUserId: missingActorId }, {
      assignedVacancyId: transferVacancyId, documentType: 'IT', documentNumber: transferDocumentNumber,
    })).rejects.toMatchObject({ code: 'P2003' });
    expect(await prisma.student.count({ where: { documentNumber: transferDocumentNumber } })).toBe(0);
    expect(await prisma.guardianStudent.count({ where: { guardianUserId: transferGuardianId } })).toBe(0);
    expect(await prisma.enrollment.count({ where: { requestId: transferRequestId } })).toBe(0);
    expect(await prisma.requestReview.count({ where: { requestId: transferRequestId } })).toBe(0);
    expect(await prisma.enrollmentRequest.findUnique({ where: { id: transferRequestId }, select: { status: true, studentId: true } }))
      .toEqual({ status: 'EN_REVISION', studentId: null });
    expect((await prisma.vacancy.findUnique({ where: { id: transferVacancyId }, select: { occupiedCount: true } }))?.occupiedCount).toBe(0);
  }, 60_000);
});
