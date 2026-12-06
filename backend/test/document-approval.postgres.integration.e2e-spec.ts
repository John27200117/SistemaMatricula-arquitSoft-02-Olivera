import { ConflictException } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { ApproveEnrollmentRequestUseCase } from '../src/modules/enrollment/application/approve-enrollment-request.use-case.js';
import type { PrismaService } from '../src/shared/infrastructure/prisma.service.js';
import {
  assertDocumentApprovalIntegrationDatabase,
  documentApprovalIntegrationDatabaseUrl,
} from '../scripts/document-approval-integration-database-url.js';

const enabled = process.env.RUN_DOCUMENT_APPROVAL_PG_INTEGRATION === '1';
const integrationIt = enabled ? it : it.skip;

type Fixture = {
  actorId: string;
  requestId: string;
  vacancyId: string;
  requirementSetId: string;
  requirementItems: Array<{ id: string; name: string; isRequired: boolean }>;
  studentId: string | null;
  identity: { documentType: string; documentNumber: string };
};

describe('document requirement approval with PostgreSQL 16', () => {
  let prisma: PrismaClient | undefined;

  beforeAll(async () => {
    if (!enabled) return;
    const url = documentApprovalIntegrationDatabaseUrl();
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
    await prisma.$connect();
    const [identity] = await prisma.$queryRaw<Array<{ database: string; version: string }>>`
      SELECT current_database() AS database, current_setting('server_version') AS version
    `;
    assertDocumentApprovalIntegrationDatabase(identity.database);
    if (!identity.version.startsWith('16.')) throw new Error('Approval integration database must run PostgreSQL 16.');
    const [migrationInfo] = await prisma.$queryRaw<Array<{ count: number; documentTable: boolean; reviewTable: boolean }>>`
      SELECT
        (SELECT count(*)::int FROM "_prisma_migrations" WHERE finished_at IS NOT NULL) AS count,
        to_regclass('public."REQUEST_DOCUMENT"') IS NOT NULL AS "documentTable",
        to_regclass('public."REQUEST_DOCUMENT_REVIEW"') IS NOT NULL AS "reviewTable"
    `;
    if (migrationInfo.count !== 13 || !migrationInfo.documentTable || !migrationInfo.reviewTable) {
      throw new Error('Approval integration requires all thirteen migrations and document tables.');
    }
  }, 20_000);

  afterAll(async () => { await prisma?.$disconnect(); });

  async function createFixture(options: {
    kind?: 'NEW_STUDENT' | 'RATIFICATION';
    requiredCount?: number;
    optionalCount?: number;
  } = {}): Promise<Fixture> {
    if (!prisma) throw new Error('PostgreSQL approval integration is not enabled.');
    const kind = options.kind ?? 'NEW_STUDENT';
    const requiredCount = options.requiredCount ?? 1;
    const optionalCount = options.optionalCount ?? 0;
    const suffix = crypto.randomUUID();
    const actorId = crypto.randomUUID();
    const periodId = crypto.randomUUID();
    const levelId = crypto.randomUUID();
    const gradeId = crypto.randomUUID();
    const sectionId = crypto.randomUUID();
    let enrollmentTypeId = '';
    const requirementSetId = crypto.randomUUID();
    const vacancyId = crypto.randomUUID();
    const requestId = crypto.randomUUID();
    const studentId = kind === 'RATIFICATION' ? crypto.randomUUID() : null;
    const identity = { documentType: 'DNI', documentNumber: `IT-${suffix}` };

    await prisma.userAccount.create({ data: { id: actorId, authSubject: `document-approval-it:${suffix}` } });
    await prisma.academicPeriod.create({ data: { id: periodId, academicYear: 2099 } });
    await prisma.educationLevel.create({ data: { id: levelId, code: `APPROVAL-${suffix}`, displayName: 'Nivel ficticio', sortOrder: 9900 } });
    await prisma.grade.create({ data: { id: gradeId, educationLevelId: levelId, displayName: 'Grado ficticio', sortOrder: 9900 } });
    await prisma.section.create({ data: { id: sectionId, gradeId, displayName: 'Sección ficticia' } });
    const type = await prisma.enrollmentType.upsert({
      where: { code: kind === 'NEW_STUDENT' ? 'MATRICULA_NUEVA' : 'RATIFICACION' },
      create: { id: crypto.randomUUID(), code: kind === 'NEW_STUDENT' ? 'MATRICULA_NUEVA' : 'RATIFICACION', displayName: 'Tipo ficticio', isActive: true },
      update: {},
      select: { id: true },
    });
    enrollmentTypeId = type.id;
    await prisma.requirementSet.create({
      data: {
        id: requirementSetId, enrollmentTypeId, enrollmentTypeLabelSnapshot: 'Tipo ficticio',
        academicPeriodId: periodId, versionNo: 1, status: 'DRAFT',
      },
    });
    const requirementItems = Array.from({ length: requiredCount + optionalCount }, (_, index) => ({
      id: crypto.randomUUID(),
      name: index < requiredCount ? `Obligatorio ${index + 1}` : `Opcional ${index - requiredCount + 1}`,
      isRequired: index < requiredCount,
    }));
    for (const [index, item] of requirementItems.entries()) {
      await prisma.requirementSetItem.create({
        data: { id: item.id, requirementSetId, name: item.name, isRequired: item.isRequired, displayOrder: index + 1 },
      });
    }
    await prisma.requirementSet.update({ where: { id: requirementSetId }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
    await prisma.vacancy.create({ data: { id: vacancyId, periodId, gradeId, sectionId, capacity: 1, occupiedCount: 0 } });

    if (studentId) {
      await prisma.student.create({ data: { id: studentId, givenNames: 'Estudiante ficticio', ...identity } });
      await prisma.guardianStudent.create({ data: { guardianUserId: actorId, studentId } });
    }
    await prisma.enrollmentRequest.create({
      data: {
        id: requestId, requestKind: kind, studentId, submittedByUserId: actorId,
        vacancyId, gradeId, periodId, requirementSetId, status: 'EN_REVISION',
      },
    });
    if (kind === 'NEW_STUDENT') {
      await prisma.enrollmentRequestApplicant.create({
        data: { requestId, submittedData: { givenNames: 'Postulante ficticio', identityDocuments: [identity] } },
      });
    }
    return { actorId, requestId, vacancyId, requirementSetId, requirementItems, studentId, identity };
  }

  async function createDocument(fixture: Fixture, itemId: string, options: {
    version?: number;
    versionSeriesId?: string;
    supersedesDocumentId?: string;
    availabilityStatus?: 'AVAILABLE' | 'UNKNOWN' | 'MISSING';
    confirmed?: boolean;
    decision?: 'APPROVED' | 'OBSERVED' | null;
    decisionAt?: Date;
  } = {}) {
    if (!prisma) throw new Error('PostgreSQL approval integration is not enabled.');
    const id = crypto.randomUUID();
    const now = new Date();
    const availabilityStatus = options.availabilityStatus ?? 'AVAILABLE';
    const document = await prisma.requestDocument.create({
      data: {
        id,
        requestId: fixture.requestId,
        requirementSetId: fixture.requirementSetId,
        requirementSetItemId: itemId,
        storageKey: `${fixture.requestId}/integration/${id}.pdf`,
        version: options.version ?? 1,
        versionSeriesId: options.versionSeriesId ?? crypto.randomUUID(),
        supersedesDocumentId: options.supersedesDocumentId ?? null,
        contentType: availabilityStatus === 'AVAILABLE' ? 'application/pdf' : null,
        sizeBytes: availabilityStatus === 'AVAILABLE' ? BigInt(633) : null,
        availabilityStatus,
        availabilityCheckedAt: availabilityStatus === 'AVAILABLE' ? now : null,
        confirmedAt: options.confirmed === false ? null : now,
        uploadedByUserId: fixture.actorId,
      },
    });
    if (options.decision) {
      await prisma.requestDocumentReview.create({
        data: {
          requestDocumentId: document.id,
          reviewerUserId: fixture.actorId,
          decision: options.decision,
          comment: 'Comentario ficticio de integración',
          ...(options.decisionAt ? { createdAt: options.decisionAt } : {}),
        },
      });
    }
    return document;
  }

  async function approve(fixture: Fixture) {
    if (!prisma) throw new Error('PostgreSQL approval integration is not enabled.');
    return new ApproveEnrollmentRequestUseCase(prisma as unknown as PrismaService).execute(
      fixture.requestId,
      { actorUserId: fixture.actorId },
      fixture.studentId ? {} : fixture.identity,
    );
  }

  async function verifyRejectedWithoutPartialApproval(fixture: Fixture) {
    if (!prisma) throw new Error('PostgreSQL approval integration is not enabled.');
    const [requestState] = await prisma.$queryRaw<Array<{ status: string; studentId: string | null }>>`
      SELECT status, student_id::text AS "studentId" FROM "ENROLLMENT_REQUEST" WHERE id = ${fixture.requestId}::uuid
    `;
    const [vacancyState] = await prisma.$queryRaw<Array<{ occupied: number }>>`
      SELECT occupied_count AS occupied FROM "VACANCY" WHERE id = ${fixture.vacancyId}::uuid
    `;
    const [counts] = await prisma.$queryRaw<Array<{ enrollments: number; guardians: number }>>`
      SELECT
        (SELECT count(*)::int FROM "ENROLLMENT" WHERE request_id = ${fixture.requestId}::uuid) AS enrollments,
        (SELECT count(*)::int FROM "GUARDIAN_STUDENT" WHERE guardian_user_id = ${fixture.actorId}::uuid) AS guardians
    `;
    expect(requestState.status).toBe('EN_REVISION');
    expect(requestState.studentId).toBe(fixture.studentId);
    expect(vacancyState.occupied).toBe(0);
    expect(counts.enrollments).toBe(0);
    expect(counts.guardians).toBe(fixture.studentId ? 1 : 0);
  }

  integrationIt('A/F: approves NEW_STUDENT with all mandatory current documents approved', async () => {
    const fixture = await createFixture({ requiredCount: 2 });
    for (const item of fixture.requirementItems) await createDocument(fixture, item.id, { decision: 'APPROVED' });
    const result = await approve(fixture);
    expect(result.currentStatus).toBe('APROBADA');
    expect('student' in result).toBe(true);
    if (!('student' in result)) throw new Error('NEW_STUDENT approval did not return its created Student.');
    expect(result.student.id).toBeTruthy();
    expect(await prisma!.enrollment.count({ where: { requestId: fixture.requestId, studentId: result.student.id } })).toBe(1);
    expect(await prisma!.guardianStudent.count({ where: { guardianUserId: fixture.actorId, studentId: result.student.id } })).toBe(1);
    const [state] = await prisma!.$queryRaw<Array<{ status: string; occupied: number }>>`
      SELECT r.status, v.occupied_count AS occupied FROM "ENROLLMENT_REQUEST" r
      JOIN "VACANCY" v ON v.id = r.vacancy_id WHERE r.id = ${fixture.requestId}::uuid
    `;
    expect(state).toEqual({ status: 'APROBADA', occupied: 1 });
  }, 20_000);

  integrationIt('B: rejects an OBSERVED current document and rolls back all approval writes', async () => {
    const fixture = await createFixture();
    await createDocument(fixture, fixture.requirementItems[0]!.id, { decision: 'OBSERVED' });
    await expect(approve(fixture)).rejects.toBeInstanceOf(ConflictException);
    await verifyRejectedWithoutPartialApproval(fixture);
  }, 20_000);

  integrationIt('C: ignores an APPROVED historical version when the current version is unreviewed', async () => {
    const fixture = await createFixture();
    const seriesId = crypto.randomUUID();
    const previous = await createDocument(fixture, fixture.requirementItems[0]!.id, {
      version: 1, versionSeriesId: seriesId, decision: 'APPROVED', decisionAt: new Date(Date.now() - 60_000),
    });
    const current = await createDocument(fixture, fixture.requirementItems[0]!.id, {
      version: 2, versionSeriesId: seriesId, supersedesDocumentId: previous.id,
    });
    await expect(approve(fixture)).rejects.toBeInstanceOf(ConflictException);
    await verifyRejectedWithoutPartialApproval(fixture);
    expect(await prisma!.requestDocument.findUniqueOrThrow({ where: { id: current.id } })).toMatchObject({ version: 2 });
  }, 20_000);

  integrationIt('D: reports the pending item when one of multiple mandatory documents lacks approval', async () => {
    const fixture = await createFixture({ requiredCount: 2 });
    await createDocument(fixture, fixture.requirementItems[0]!.id, { decision: 'APPROVED' });
    await createDocument(fixture, fixture.requirementItems[1]!.id);
    const error = await approve(fixture).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ConflictException);
    if (!(error instanceof ConflictException)) throw error;
    expect(error.getResponse()).toMatchObject({
      code: 'REQUIRED_DOCUMENTS_INCOMPLETE',
      pendingRequirements: [{ requirementSetItemId: fixture.requirementItems[1]!.id, name: fixture.requirementItems[1]!.name }],
    });
    await verifyRejectedWithoutPartialApproval(fixture);
  }, 20_000);

  integrationIt('E: does not block an approved required item for a missing optional document', async () => {
    const fixture = await createFixture({ requiredCount: 1, optionalCount: 1 });
    await createDocument(fixture, fixture.requirementItems[0]!.id, { decision: 'APPROVED' });
    const result = await approve(fixture);
    expect(result.currentStatus).toBe('APROBADA');
    expect(await prisma!.requestDocument.count({ where: { requestId: fixture.requestId, requirementSetItemId: fixture.requirementItems[1]!.id } })).toBe(0);
  }, 20_000);

  integrationIt('G: RATIFICATION reuses its existing Student and rejects incomplete required documentation', async () => {
    const complete = await createFixture({ kind: 'RATIFICATION' });
    await createDocument(complete, complete.requirementItems[0]!.id, { decision: 'APPROVED' });
    const studentCountBefore = await prisma!.student.count();
    const result = await approve(complete);
    expect(result.currentStatus).toBe('APROBADA');
    expect(result.enrollment.studentId).toBe(complete.studentId);
    expect(await prisma!.student.count()).toBe(studentCountBefore);

    const incomplete = await createFixture({ kind: 'RATIFICATION' });
    await expect(approve(incomplete)).rejects.toBeInstanceOf(ConflictException);
    await verifyRejectedWithoutPartialApproval(incomplete);
    expect(await prisma!.student.count({ where: { id: incomplete.studentId! } })).toBe(1);
  }, 20_000);
});
