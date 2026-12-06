import { jest } from '@jest/globals';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { PrismaService } from '../src/shared/infrastructure/prisma.service.js';
import { SupabaseDocumentStorageAdapter } from '../src/modules/enrollment/infrastructure/supabase-document-storage.adapter.js';
import { ConfirmDocumentUploadUseCase } from '../src/modules/enrollment/application/confirm-document-upload.use-case.js';
import {
  assertDocumentIntegrationDatabase,
  documentIntegrationDatabaseUrl,
} from '../scripts/document-integration-database-url.js';

const enabled = process.env.RUN_DOCUMENT_CONFIRMATION_PG_INTEGRATION === '1';
const integrationIt = enabled ? it : it.skip;
const pdf = Buffer.alloc(633);
pdf.write('%PDF-1.7 integration test');

type Fixture = { userId: string; requestId: string; intentId: string };
type StorageDouble = Pick<SupabaseDocumentStorageAdapter, 'downloadObject'>;

describe('ConfirmDocumentUploadUseCase with PostgreSQL 16', () => {
  let prisma: PrismaClient | undefined;

  beforeAll(async () => {
    if (!enabled) return;
    const url = documentIntegrationDatabaseUrl();
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
    await prisma.$connect();

    const [identity] = await prisma.$queryRaw<Array<{ database: string; version: string }>>`
      SELECT current_database() AS database, current_setting('server_version') AS version
    `;
    assertDocumentIntegrationDatabase(identity.database);
    if (!identity.version.startsWith('16.')) throw new Error('Integration database must run PostgreSQL 16.');
    const [migrationCount] = await prisma.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM "_prisma_migrations" WHERE finished_at IS NOT NULL
    `;
    if (migrationCount.count !== 13) throw new Error('The integration database must have exactly thirteen applied migrations.');
  }, 20_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  async function createFixture(expiresAt: Date): Promise<Fixture> {
    if (!prisma) throw new Error('PostgreSQL integration is not enabled.');
    const userId = crypto.randomUUID();
    const periodId = crypto.randomUUID();
    const levelId = crypto.randomUUID();
    const gradeId = crypto.randomUUID();
    const sectionId = crypto.randomUUID();
    const enrollmentTypeId = crypto.randomUUID();
    const requirementSetId = crypto.randomUUID();
    const requirementItemId = crypto.randomUUID();
    const vacancyId = crypto.randomUUID();
    const requestId = crypto.randomUUID();
    const intentId = crypto.randomUUID();
    const versionSeriesId = crypto.randomUUID();

    await prisma.userAccount.create({ data: { id: userId, authSubject: `document-it:${userId}` } });
    await prisma.academicPeriod.create({ data: { id: periodId, academicYear: 2099 } });
    await prisma.educationLevel.create({ data: { id: levelId, code: `IT-${levelId}`, displayName: 'Nivel ficticio', sortOrder: 9900 } });
    await prisma.grade.create({ data: { id: gradeId, educationLevelId: levelId, displayName: 'Grado ficticio', sortOrder: 9900 } });
    await prisma.section.create({ data: { id: sectionId, gradeId, displayName: 'Sección ficticia' } });
    const enrollmentType = await prisma.enrollmentType.upsert({
      where: { code: 'MATRICULA_NUEVA' },
      create: { id: enrollmentTypeId, code: 'MATRICULA_NUEVA', displayName: 'Tipo ficticio', isActive: true },
      update: {},
      select: { id: true },
    });
    await prisma.requirementSet.create({
      data: {
        id: requirementSetId, enrollmentTypeId: enrollmentType.id, enrollmentTypeLabelSnapshot: 'Tipo ficticio',
        academicPeriodId: periodId, versionNo: 1, status: 'DRAFT',
      },
    });
    await prisma.requirementSetItem.create({
      data: { id: requirementItemId, requirementSetId, name: 'PDF ficticio', isRequired: true, displayOrder: 1 },
    });
    await prisma.vacancy.create({ data: { id: vacancyId, periodId, gradeId, sectionId, capacity: 1, occupiedCount: 0 } });
    await prisma.enrollmentRequest.create({
      data: {
        id: requestId, requestKind: 'NEW_STUDENT', studentId: null, submittedByUserId: userId,
        vacancyId, gradeId, periodId, requirementSetId, status: 'PENDIENTE',
      },
    });
    await prisma.documentUploadIntent.create({
      data: {
        id: intentId, requestId, requirementSetId, requirementSetItemId: requirementItemId,
        requestedByUserId: userId, storageKey: `${requestId}/${intentId}.pdf`, fileExtension: 'pdf',
        declaredContentType: 'application/pdf', declaredSizeBytes: BigInt(pdf.byteLength),
        versionSeriesId, expiresAt,
        createdAt: new Date(Math.min(Date.now() - 1_000, expiresAt.getTime() - 1)),
      },
    });
    return { userId, requestId, intentId };
  }

  function makeUseCase(storage: StorageDouble = { downloadObject: async () => ({ bytes: pdf, contentType: 'application/pdf' }) }) {
    if (!prisma) throw new Error('PostgreSQL integration is not enabled.');
    return new ConfirmDocumentUploadUseCase(
      prisma as unknown as PrismaService,
      storage as SupabaseDocumentStorageAdapter,
    );
  }

  async function documentCount(intentId: string): Promise<number> {
    if (!prisma) throw new Error('PostgreSQL integration is not enabled.');
    const [row] = await prisma.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM "REQUEST_DOCUMENT" WHERE "upload_intent_id" = ${intentId}::uuid
    `;
    return row.count;
  }

  integrationIt('A: rejects an expired intent and leaves PostgreSQL metadata unchanged', async () => {
    const fixture = await createFixture(new Date(Date.now() - 1_000));
    await expect(makeUseCase().execute(fixture.requestId, fixture.intentId, fixture.userId)).rejects.toThrow();
    expect(await documentCount(fixture.intentId)).toBe(0);
    expect((await prisma!.documentUploadIntent.findUniqueOrThrow({ where: { id: fixture.intentId } })).confirmedAt).toBeNull();
  }, 20_000);

  integrationIt('B: rejects expiresAt equal to the confirmation instant', async () => {
    const boundary = new Date();
    const fixture = await createFixture(boundary);
    const RealDate = globalThis.Date;
    globalThis.Date = class extends RealDate {
      constructor(value?: string | number | Date) {
        if (value === undefined) super(boundary.getTime());
        else if (value instanceof RealDate) super(value.getTime());
        else super(value);
      }
      static now() { return boundary.getTime(); }
    } as DateConstructor;
    try {
      await expect(makeUseCase().execute(fixture.requestId, fixture.intentId, fixture.userId)).rejects.toThrow();
    } finally {
      globalThis.Date = RealDate;
    }
    expect(await documentCount(fixture.intentId)).toBe(0);
  }, 20_000);

  integrationIt('C: atomically rejects an intent that expires while Storage is validated', async () => {
    const fixture = await createFixture(new Date(Date.now() + 60_000));
    const storage: StorageDouble = {
      downloadObject: async () => {
        await prisma!.documentUploadIntent.update({ where: { id: fixture.intentId }, data: { expiresAt: new Date(Date.now() - 1) } });
        return { bytes: pdf, contentType: 'application/pdf' };
      },
    };
    await expect(makeUseCase(storage).execute(fixture.requestId, fixture.intentId, fixture.userId)).rejects.toThrow();
    expect(await documentCount(fixture.intentId)).toBe(0);
    expect((await prisma!.documentUploadIntent.findUniqueOrThrow({ where: { id: fixture.intentId } })).confirmedAt).toBeNull();
  }, 20_000);

  integrationIt('D: concurrent confirmations create exactly one document row', async () => {
    const fixture = await createFixture(new Date(Date.now() + 60_000));
    let arrivals = 0;
    let release!: () => void;
    const bothAtStorage = new Promise<void>((resolve) => { release = resolve; });
    const storage: StorageDouble = {
      downloadObject: async () => {
        arrivals += 1;
        if (arrivals === 2) release();
        await bothAtStorage;
        return { bytes: pdf, contentType: 'application/pdf' };
      },
    };
    const useCase = makeUseCase(storage);
    const outcomes = await Promise.allSettled([
      useCase.execute(fixture.requestId, fixture.intentId, fixture.userId),
      useCase.execute(fixture.requestId, fixture.intentId, fixture.userId),
    ]);

    expect(outcomes.every((outcome) => outcome.status === 'fulfilled')).toBe(true);
    const ids = outcomes.map((outcome) => outcome.status === 'fulfilled' ? outcome.value.id : null);
    expect(new Set(ids).size).toBe(1);
    expect(await documentCount(fixture.intentId)).toBe(1);
    expect((await prisma!.documentUploadIntent.findUniqueOrThrow({ where: { id: fixture.intentId } })).confirmedAt).not.toBeNull();
  }, 20_000);

  integrationIt('E: retry returns the existing row and keeps the count at one', async () => {
    const fixture = await createFixture(new Date(Date.now() + 60_000));
    const useCase = makeUseCase();
    const first = await useCase.execute(fixture.requestId, fixture.intentId, fixture.userId);
    const retry = await useCase.execute(fixture.requestId, fixture.intentId, fixture.userId);

    expect(retry.id).toBe(first.id);
    expect(await documentCount(fixture.intentId)).toBe(1);
  }, 20_000);

  integrationIt('verifies PostgreSQL uniqueness and that no intent has multiple document rows', async () => {
    const [integrity] = await prisma!.$queryRaw<Array<{
      duplicateIntentLinks: number;
      uniqueIndexes: number;
      appliedMigrations: number;
    }>>`
      SELECT
        (SELECT count(*)::int FROM (
          SELECT upload_intent_id FROM "REQUEST_DOCUMENT"
          WHERE upload_intent_id IS NOT NULL
          GROUP BY upload_intent_id HAVING count(*) > 1
        ) duplicates) AS "duplicateIntentLinks",
        (SELECT count(*)::int FROM pg_index i
          JOIN pg_class c ON c.oid = i.indexrelid
          WHERE i.indisunique AND c.relname IN (
            'request_document_upload_intent_uq', 'request_document_storage_key_uq'
          )) AS "uniqueIndexes",
        (SELECT count(*)::int FROM "_prisma_migrations" WHERE finished_at IS NOT NULL) AS "appliedMigrations"
    `;
    expect(integrity.duplicateIntentLinks).toBe(0);
    expect(integrity.uniqueIndexes).toBe(2);
    expect(integrity.appliedMigrations).toBe(6);
  }, 20_000);
});
