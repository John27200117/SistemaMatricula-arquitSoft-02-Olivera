import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { ConflictException } from '@nestjs/common';
import { ApproveEnrollmentRequestUseCase } from '../src/modules/enrollment/application/approve-enrollment-request.use-case.js';
import type { PrismaService } from '../src/shared/infrastructure/prisma.service.js';
import {
  assertStudentIdentityIntegrationDatabase,
  studentIdentityIntegrationDatabaseUrl,
} from '../scripts/student-identity-integration-database-url.js';

// Opt-in only. Requires the isolated integration database to have the new
// student identity migration applied. This suite is intentionally not run
// while preparing the migration.
const enabled = process.env.RUN_STUDENT_IDENTITY_PG_INTEGRATION === '1';
const integrationIt = enabled ? it : it.skip;

describe('normalized student identity uniqueness (PostgreSQL integration)', () => {
  let clients: PrismaClient[] = [];
  let fixtureIds: string[] = [];

  beforeAll(async () => {
    if (!enabled) return;
    const url = studentIdentityIntegrationDatabaseUrl();
    clients = [0, 1].map(() => new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) }));
    await Promise.all(clients.map((client) => client.$connect()));

    const [identity] = await clients[0]!.$queryRaw<Array<{ database: string; version: string }>>`
      SELECT current_database() AS database, current_setting('server_version') AS version
    `;
    assertStudentIdentityIntegrationDatabase(identity.database);
    if (!identity.version.startsWith('16.')) throw new Error('Integration database must run PostgreSQL 16.');

    const [integrity] = await clients[0]!.$queryRaw<Array<{ migrations: number; identityIndex: number }>>`
      SELECT
        (SELECT count(*)::int FROM "_prisma_migrations" WHERE finished_at IS NOT NULL) AS migrations,
        (SELECT count(*)::int FROM pg_indexes
          WHERE schemaname = 'public' AND tablename = 'STUDENT'
            AND indexname = 'student_document_identity_normalized_uq') AS "identityIndex"
    `;
    if (integrity.migrations !== 13 || integrity.identityIndex !== 1) {
      throw new Error('Integration database must have exactly thirteen migrations and the normalized identity index.');
    }
  }, 20_000);

  afterEach(async () => {
    if (!clients.length || !fixtureIds.length) return;
    await clients[0]!.student.deleteMany({ where: { id: { in: fixtureIds } } });
    fixtureIds = [];
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
    clients = [];
  });

  async function studentData() {
    const id = crypto.randomUUID();
    fixtureIds.push(id);
    return { id, documentType: `IT-${id}`, documentNumber: `DOC-${id}` };
  }

  async function createApprovalFixture(kind: 'NEW_STUDENT' | 'RATIFICATION', identity: { documentType: string; documentNumber: string }) {
    const client = clients[0]!;
    const suffix = crypto.randomUUID();
    const userId = crypto.randomUUID();
    const periodId = crypto.randomUUID();
    const levelId = crypto.randomUUID();
    const gradeId = crypto.randomUUID();
    const sectionId = crypto.randomUUID();
    let typeId = '';
    const setId = crypto.randomUUID();
    const vacancyId = crypto.randomUUID();
    const requestId = crypto.randomUUID();
    const studentId = kind === 'RATIFICATION' ? crypto.randomUUID() : undefined;

    await client.userAccount.create({ data: { id: userId, authSubject: `student-identity-it:${suffix}` } });
    await client.academicPeriod.create({ data: { id: periodId, academicYear: 2099 } });
    await client.educationLevel.create({ data: { id: levelId, code: `IDENTITY-${suffix}`, displayName: 'Nivel de prueba', sortOrder: 9900 } });
    await client.grade.create({ data: { id: gradeId, educationLevelId: levelId, displayName: 'Grado de prueba', sortOrder: 9900 } });
    await client.section.create({ data: { id: sectionId, gradeId, displayName: 'Sección de prueba' } });
    const type = await client.enrollmentType.upsert({
      where: { code: kind === 'NEW_STUDENT' ? 'MATRICULA_NUEVA' : 'RATIFICACION' },
      create: { id: crypto.randomUUID(), code: kind === 'NEW_STUDENT' ? 'MATRICULA_NUEVA' : 'RATIFICACION', displayName: 'Tipo de prueba', isActive: true },
      update: {},
      select: { id: true },
    });
    typeId = type.id;
    await client.requirementSet.create({
      data: {
        id: setId, enrollmentTypeId: typeId, enrollmentTypeLabelSnapshot: 'Tipo de prueba',
        academicPeriodId: periodId, versionNo: 1, status: 'DRAFT',
      },
    });
    await client.requirementSet.update({ where: { id: setId }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
    await client.vacancy.create({ data: { id: vacancyId, periodId, gradeId, sectionId, capacity: 1, occupiedCount: 0 } });

    if (studentId) {
      await client.student.create({ data: { id: studentId, ...identity } });
      await client.guardianStudent.create({ data: { guardianUserId: userId, studentId } });
    }
    await client.enrollmentRequest.create({
      data: {
        id: requestId, requestKind: kind, studentId: studentId ?? null, submittedByUserId: userId,
        vacancyId, gradeId, periodId, requirementSetId: setId, status: 'EN_REVISION',
      },
    });
    if (kind === 'NEW_STUDENT') {
      await client.enrollmentRequestApplicant.create({
        data: { requestId, submittedData: { givenNames: 'Postulante ficticio', identityDocuments: [identity] } },
      });
    }
    return { userId, periodId, setId, vacancyId, requestId, studentId };
  }

  integrationIt('rejects case and outer-space variants through PostgreSQL unique index', async () => {
    const first = await studentData();
    await clients[0]!.student.create({ data: { ...first, documentType: ` ${first.documentType.toLowerCase()} ` } });
    await expect(clients[1]!.student.create({ data: first })).rejects.toMatchObject({ code: 'P2002' });
  }, 20_000);

  integrationIt('allows same number for different document types and preserves internal spaces and hyphens', async () => {
    const first = await studentData();
    const secondId = crypto.randomUUID();
    fixtureIds.push(secondId);
    await clients[0]!.student.create({ data: { ...first, documentType: 'TYPE-A', documentNumber: 'AB 12-X' } });
    await expect(clients[1]!.student.create({
      data: { id: secondId, documentType: 'TYPE-B', documentNumber: 'AB 12-X' },
    })).resolves.toBeDefined();
  }, 20_000);

  integrationIt('does not collapse internal spaces or punctuation during normalization', async () => {
    const firstId = crypto.randomUUID();
    const secondId = crypto.randomUUID();
    const thirdId = crypto.randomUUID();
    fixtureIds.push(firstId, secondId, thirdId);
    await clients[0]!.student.create({ data: { id: firstId, documentType: 'DNI', documentNumber: 'AB 12-X' } });
    await clients[1]!.student.create({ data: { id: secondId, documentType: 'DNI', documentNumber: 'AB12-X' } });
    await clients[1]!.student.create({ data: { id: thirdId, documentType: 'DNI', documentNumber: 'AB 12X' } });
    expect(await clients[0]!.student.count({ where: { id: { in: fixtureIds } } })).toBe(3);
  }, 20_000);

  integrationIt('serializes concurrent duplicate inserts across independent PostgreSQL connections', async () => {
    const firstId = crypto.randomUUID();
    const secondId = crypto.randomUUID();
    fixtureIds.push(firstId, secondId);
    const identity = { documentType: `IT-${crypto.randomUUID()}`, documentNumber: `DOC-${crypto.randomUUID()}` };
    const results = await Promise.allSettled([
      clients[0]!.student.create({ data: { id: firstId, ...identity } }),
      clients[1]!.student.create({
        data: { id: secondId, documentType: ` ${identity.documentType.toLowerCase()} `, documentNumber: ` ${identity.documentNumber} ` },
      }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);

    const [normalizedCount] = await clients[0]!.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count
      FROM "STUDENT"
      WHERE UPPER(BTRIM("document_type")) = UPPER(BTRIM(${identity.documentType}))
        AND UPPER(BTRIM("document_number")) = UPPER(BTRIM(${identity.documentNumber}))
    `;
    expect(normalizedCount.count).toBe(1);
  }, 20_000);

  integrationIt('excludes null, empty, and outer-space-only identity values', async () => {
    const rows = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    fixtureIds.push(...rows);
    for (const [index, id] of rows.entries()) {
      await clients[0]!.student.create({
        data: {
          id,
          documentType: index === 0 ? null : index === 1 ? '' : '   ',
          documentNumber: index === 0 ? 'X' : index === 1 ? null : '   ',
        },
      });
    }
    expect(await clients[0]!.student.count({ where: { id: { in: rows } } })).toBe(3);
  }, 20_000);

  integrationIt('NEW_STUDENT approval returns an actual controlled 409 for an existing normalized identity', async () => {
    const identity = { documentType: 'DNI', documentNumber: `DUP-${crypto.randomUUID()}` };
    const fixture = await createApprovalFixture('NEW_STUDENT', identity);
    const existingId = crypto.randomUUID();
    await clients[0]!.student.create({ data: { id: existingId, documentType: ' dni ', documentNumber: ` ${identity.documentNumber.toLowerCase()} ` } });

    const useCase = new ApproveEnrollmentRequestUseCase(clients[0] as unknown as PrismaService);
    let thrown: unknown;
    try {
      await useCase.execute(fixture.requestId, { actorUserId: fixture.userId }, identity);
    } catch (error) { thrown = error; }

    expect(thrown).toBeInstanceOf(ConflictException);
    expect((thrown as ConflictException).getStatus()).toBe(409);
    expect((thrown as ConflictException).getResponse()).toMatchObject({ code: 'STUDENT_IDENTITY_DUPLICATE' });
    const [matchingIdentityCount] = await clients[0]!.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM "STUDENT"
      WHERE UPPER(BTRIM("document_type")) = UPPER(BTRIM(${identity.documentType}))
        AND UPPER(BTRIM("document_number")) = UPPER(BTRIM(${identity.documentNumber}))
    `;
    expect(matchingIdentityCount.count).toBe(1);
    expect(await clients[0]!.enrollment.count({ where: { requestId: fixture.requestId } })).toBe(0);
    expect(await clients[0]!.guardianStudent.count({ where: { guardianUserId: fixture.userId } })).toBe(0);
    expect((await clients[0]!.enrollmentRequest.findUniqueOrThrow({ where: { id: fixture.requestId } })).status).toBe('EN_REVISION');
    expect((await clients[0]!.vacancy.findUniqueOrThrow({ where: { id: fixture.vacancyId } })).occupiedCount).toBe(0);
  }, 20_000);

  integrationIt('RATIFICATION reuses its linked Student and creates no duplicate Student', async () => {
    const identity = { documentType: `RAT-${crypto.randomUUID()}`, documentNumber: `RAT-${crypto.randomUUID()}` };
    const fixture = await createApprovalFixture('RATIFICATION', identity);
    const before = await clients[0]!.student.count();
    const useCase = new ApproveEnrollmentRequestUseCase(clients[0] as unknown as PrismaService);

    const result = await useCase.execute(fixture.requestId, { actorUserId: fixture.userId });

    expect(result.currentStatus).toBe('APROBADA');
    expect(result.enrollment.studentId).toBe(fixture.studentId);
    expect(await clients[0]!.student.count()).toBe(before);
  }, 20_000);
});
