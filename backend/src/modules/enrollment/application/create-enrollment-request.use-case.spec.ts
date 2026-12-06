import { jest } from '@jest/globals';
import type { Response } from 'express';
import type { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import type { CreateEnrollmentRequestDto } from '../presentation/dto/create-enrollment-request.dto.js';
import { EnrollmentCatalogController } from '../presentation/enrollment-catalog.controller.js';
import {
  CreateEnrollmentRequestUseCase,
  createRequestFingerprint,
  type IdempotentOutcome,
} from './create-enrollment-request.use-case.js';

type AsyncMock<Args extends unknown[], Result> = jest.Mock<
  (...args: Args) => Promise<Result>
>;

interface RawQuery {
  values: unknown[];
  strings: readonly string[];
}

interface CreatedRequest {
  id: string;
  studentId: string;
  submittedByUserId: string;
  vacancyId: string;
  periodId: string;
  requirementSetId: string;
  status: string;
  createdAt: Date;
}

interface StoredIdempotencyRecord {
  id?: string;
  requestFingerprint: string;
  processingStatus: string;
  responseStatus: number | null;
  responseBody: unknown | null;
}

interface IdempotencyUpdate {
  where: { id: string };
  data: {
    processingStatus: string;
    responseStatus: number;
    responseBody: unknown;
  };
}

interface MockTransaction {
  $queryRaw: AsyncMock<[RawQuery], Array<{ id: string }>>;
  idempotencyRecord: {
    findUnique: AsyncMock<[unknown], StoredIdempotencyRecord | null>;
    update: AsyncMock<[IdempotencyUpdate], unknown>;
  };
  guardianStudent: { findUnique: AsyncMock<[unknown], object | null> };
  enrollmentType: {
    findUnique: AsyncMock<[unknown], { id: string; code: string; isActive: boolean } | null>;
  };
  vacancy: {
    findUnique: AsyncMock<
      [unknown],
      { id: string; periodId: string; capacity: number; occupiedCount: number } | null
    >;
  };
  enrollment: { findFirst: AsyncMock<[unknown], object | null> };
  enrollmentRequest: {
    findFirst: AsyncMock<[unknown], object | null>;
    create: AsyncMock<[unknown], CreatedRequest>;
  };
  requirementSet: { findFirst: AsyncMock<[unknown], { id: string } | null> };
}

type TransactionCallback = (tx: MockTransaction) => Promise<IdempotentOutcome>;
type MockPrisma = {
  $transaction: AsyncMock<[TransactionCallback], IdempotentOutcome>;
};

function asyncMock<Args extends unknown[], Result>(
  implementation?: (...args: Args) => Promise<Result>,
): AsyncMock<Args, Result> {
  const mock = jest.fn<(...args: Args) => Promise<Result>>();
  if (implementation) mock.mockImplementation(implementation);
  return mock;
}

describe('CreateEnrollmentRequestUseCase idempotency', () => {
  let useCase: CreateEnrollmentRequestUseCase;
  let prisma: MockPrisma;
  let transaction: MockTransaction;
  let claimResult: Array<{ id: string }>;
  let lookupResult: StoredIdempotencyRecord | null;
  let requestCreate: AsyncMock<[unknown], CreatedRequest>;

  const userId = '11111111-1111-4111-8111-111111111111';
  const dto: CreateEnrollmentRequestDto = {
    studentId: '22222222-2222-4222-8222-222222222222',
    vacancyId: '33333333-3333-4333-8333-333333333333',
    enrollmentTypeId: '44444444-4444-4444-8444-444444444444',
  };
  const created: CreatedRequest = {
    id: 'request-id',
    studentId: dto.studentId,
    submittedByUserId: userId,
    vacancyId: dto.vacancyId,
    periodId: 'period-id',
    requirementSetId: 'set-id',
    status: 'PENDIENTE',
    createdAt: new Date('2026-11-29T00:00:00Z'),
  };

  function createTransaction(): MockTransaction {
    return {
      $queryRaw: asyncMock(async () => claimResult),
      idempotencyRecord: {
        findUnique: asyncMock(async () => lookupResult),
        update: asyncMock(async () => ({})),
      },
      guardianStudent: {
        findUnique: asyncMock(async () => ({ guardianUserId: userId, studentId: dto.studentId })),
      },
      enrollmentType: {
        findUnique: asyncMock(async () => ({ id: dto.enrollmentTypeId, code: 'RATIFICACION', isActive: true })),
      },
      vacancy: {
        findUnique: asyncMock(async () => ({
          id: dto.vacancyId,
          periodId: 'period-id',
          capacity: 30,
          occupiedCount: 0,
        })),
      },
      enrollment: { findFirst: asyncMock(async () => null) },
      enrollmentRequest: {
        findFirst: asyncMock(async () => null),
        create: requestCreate,
      },
      requirementSet: { findFirst: asyncMock(async () => ({ id: 'set-id' })) },
    };
  }

  function createPrisma(mockTransaction: MockTransaction): MockPrisma {
    return {
      $transaction: asyncMock(async (callback) => callback(mockTransaction)),
    };
  }

  beforeEach(() => {
    claimResult = [{ id: 'claim-id' }];
    lookupResult = null;
    requestCreate = asyncMock(async () => created);
    transaction = createTransaction();
    prisma = createPrisma(transaction);
    useCase = new CreateEnrollmentRequestUseCase(
      prisma as unknown as PrismaService,
    );
  });

  it('rejects a missing key', async () => {
    await expect(useCase.execute(dto, userId)).rejects.toMatchObject({ status: 400 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects an invalid key', async () => {
    await expect(useCase.execute(dto, userId, 'bad key')).rejects.toMatchObject({ status: 400 });
    await expect(useCase.execute(dto, userId, 'short')).rejects.toMatchObject({ status: 400 });
  });

  it('claims a new key, creates once, and stores the successful response', async () => {
    const outcome = await useCase.execute(dto, userId, 'request-abc-123');
    expect(outcome).toMatchObject({ status: 201, body: created, replayed: false });
    expect(requestCreate).toHaveBeenCalledTimes(1);
  });

  it('replays the stored response for the same key and body', async () => {
    claimResult = [];
    lookupResult = {
      requestFingerprint: createRequestFingerprint(dto),
      processingStatus: 'COMPLETED',
      responseStatus: 201,
      responseBody: created,
    };

    const outcome = await useCase.execute(dto, userId, 'request-abc-123');
    expect(outcome).toEqual({ status: 201, body: created, replayed: true });
    expect(requestCreate).not.toHaveBeenCalled();
  });

  it('rejects reusing the key with a different payload', async () => {
    claimResult = [];
    lookupResult = {
      requestFingerprint: createRequestFingerprint(dto),
      processingStatus: 'COMPLETED',
      responseStatus: 201,
      responseBody: created,
    };

    await expect(
      useCase.execute(
        { ...dto, vacancyId: '55555555-5555-4555-8555-555555555555' },
        userId,
        'request-abc-123',
      ),
    ).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({ code: 'IDEMPOTENCY_KEY_REUSED' }),
    });
    expect(requestCreate).not.toHaveBeenCalled();
  });

  it('normalizes UUID capitalization and hashes the same semantic body equally', () => {
    const uppercase: CreateEnrollmentRequestDto = {
      studentId: dto.studentId.toUpperCase(),
      vacancyId: dto.vacancyId.toUpperCase(),
      enrollmentTypeId: dto.enrollmentTypeId.toUpperCase(),
    };
    expect(createRequestFingerprint(uppercase)).toBe(createRequestFingerprint(dto));
  });

  it('produces a different hash when a consumed body field changes', () => {
    expect(createRequestFingerprint(dto)).not.toBe(
      createRequestFingerprint({ ...dto, vacancyId: '55555555-5555-4555-8555-555555555555' }),
    );
  });

  it('returns IN_PROGRESS for an existing processing key with the same fingerprint', async () => {
    claimResult = [];
    lookupResult = {
      requestFingerprint: createRequestFingerprint(dto),
      processingStatus: 'PROCESSING',
      responseStatus: null,
      responseBody: null,
    };

    await expect(useCase.execute(dto, userId, 'request-abc-123')).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'IDEMPOTENCY_IN_PROGRESS' }),
    });
  });

  it('returns KEY_REUSED for an existing processing key with a different fingerprint', async () => {
    claimResult = [];
    lookupResult = {
      requestFingerprint: createRequestFingerprint(dto),
      processingStatus: 'PROCESSING',
      responseStatus: null,
      responseBody: null,
    };

    await expect(
      useCase.execute(
        { ...dto, vacancyId: '55555555-5555-4555-8555-555555555555' },
        userId,
        'request-abc-123',
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'IDEMPOTENCY_KEY_REUSED' }),
    });
  });

  it('isolates the claim by authenticated user and fixed operation scope', async () => {
    const parameters: unknown[][] = [];
    const secondUser = '99999999-9999-4999-8999-999999999999';
    const runForUser = async (actorId: string) => {
      const tx = createTransaction();
      tx.$queryRaw.mockImplementation(async (query) => {
        parameters.push(query.values);
        return [{ id: 'claim-id' }];
      });
      tx.guardianStudent.findUnique.mockResolvedValue({});
      tx.enrollmentType.findUnique.mockResolvedValue({ isActive: true, id: dto.enrollmentTypeId, code: 'RATIFICACION' });
      tx.vacancy.findUnique.mockResolvedValue({
        id: dto.vacancyId,
        periodId: 'period-id',
        capacity: 2,
        occupiedCount: 0,
      });
      tx.requirementSet.findFirst.mockResolvedValue({ id: 'set-id' });
      const isolatedUseCase = new CreateEnrollmentRequestUseCase(
        createPrisma(tx) as unknown as PrismaService,
      );
      await isolatedUseCase.execute(dto, actorId, 'request-abc-123');
    };

    await runForUser(userId);
    await runForUser(secondUser);
    expect(parameters[0]).toContain(userId);
    expect(parameters[1]).toContain(secondUser);
    expect(parameters[0]).toContain('POST:/api/v1/enrollment-requests');
    expect(parameters[1]).toContain('POST:/api/v1/enrollment-requests');
  });

  it('stores terminal business errors for deterministic replay', async () => {
    const failedTransaction = createTransaction();
    failedTransaction.guardianStudent.findUnique.mockResolvedValue(null);
    prisma.$transaction.mockImplementationOnce(async (callback) => callback(failedTransaction));

    const result = await useCase.execute(dto, userId, 'request-abc-123');
    expect(result.status).toBe(403);
    expect(result.replayed).toBe(false);
    expect(failedTransaction.idempotencyRecord.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ processingStatus: 'COMPLETED', responseStatus: 403 }) }),
    );
  });

  it('does not complete a key after a technical failure and allows retry', async () => {
    let failCompletion = true;
    let storedRecord: StoredIdempotencyRecord | null = null;
    let committedRequests = 0;
    const tx = createTransaction();
    tx.$queryRaw.mockImplementation(async (query) => {
      if (storedRecord) return [];
      const fingerprint = query.values[3];
      if (typeof fingerprint !== 'string') throw new Error('Expected fingerprint bind value.');
      storedRecord = {
        id: 'claim-id',
        requestFingerprint: fingerprint,
        processingStatus: 'PROCESSING',
        responseStatus: null,
        responseBody: null,
      };
      return [{ id: 'claim-id' }];
    });
    tx.idempotencyRecord.findUnique.mockImplementation(async () => storedRecord);
    tx.idempotencyRecord.update.mockImplementation(async ({ data }) => {
      if (failCompletion) throw new Error('database unavailable while storing response');
      storedRecord = storedRecord ? { ...storedRecord, ...data } : null;
      return storedRecord;
    });
    tx.enrollmentRequest.create.mockImplementation(async () => {
      committedRequests += 1;
      return created;
    });

    prisma.$transaction.mockImplementation(async (callback) => {
      const previousRecord = storedRecord && { ...storedRecord };
      const previousRequestCount = committedRequests;
      try {
        return await callback(tx);
      } catch (error) {
        storedRecord = previousRecord;
        committedRequests = previousRequestCount;
        throw error;
      }
    });

    await expect(useCase.execute(dto, userId, 'request-abc-123')).rejects.toThrow(
      'database unavailable while storing response',
    );
    expect(storedRecord).toBeNull();
    expect(committedRequests).toBe(0);

    failCompletion = false;
    expect((await useCase.execute(dto, userId, 'request-abc-123')).status).toBe(201);
    const completedRecord = storedRecord as StoredIdempotencyRecord | null;
    expect(completedRecord?.processingStatus).toBe('COMPLETED');
    expect(committedRequests).toBe(1);
  });

  it('marks replay outcomes for the controller to emit the replay header', async () => {
    claimResult = [];
    lookupResult = {
      requestFingerprint: createRequestFingerprint(dto),
      processingStatus: 'COMPLETED',
      responseStatus: 409,
      responseBody: { code: 'BUSINESS_CONFLICT' },
    };
    expect(await useCase.execute(dto, userId, 'request-abc-123')).toEqual({
      status: 409,
      body: { code: 'BUSINESS_CONFLICT' },
      replayed: true,
    });
  });

  it('uses the database conflict-safe claim path for simultaneous requests', async () => {
    const sqlQueries: RawQuery[] = [];
    let first = true;
    let storedRecord: StoredIdempotencyRecord | null = null;
    const tx = createTransaction();
    tx.$queryRaw.mockImplementation(async (query) => {
      sqlQueries.push(query);
      if (first) {
        first = false;
        const fingerprint = query.values[3];
        if (typeof fingerprint !== 'string') throw new Error('Expected fingerprint bind value.');
        storedRecord = {
          requestFingerprint: fingerprint,
          processingStatus: 'PROCESSING',
          responseStatus: null,
          responseBody: null,
        };
        return [{ id: 'claim-id' }];
      }
      return [];
    });
    tx.idempotencyRecord.findUnique.mockImplementation(async () => storedRecord);
    tx.idempotencyRecord.update.mockImplementation(async ({ data }) => {
      storedRecord = storedRecord ? { ...storedRecord, ...data } : null;
      return storedRecord;
    });
    const concurrentUseCase = new CreateEnrollmentRequestUseCase(
      createPrisma(tx) as unknown as PrismaService,
    );

    const outcomes = await Promise.allSettled([
      concurrentUseCase.execute(dto, userId, 'request-abc-123'),
      concurrentUseCase.execute(dto, userId, 'request-abc-123'),
    ]);
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome.status === 'rejected')).toHaveLength(1);
    expect(sqlQueries).toHaveLength(2);
    expect(sqlQueries[0]?.strings.join(' ')).toContain('ON CONFLICT');
    expect(requestCreate).toHaveBeenCalledTimes(1);
  });
});

describe('EnrollmentCatalogController idempotency response', () => {
  it('sets the stored HTTP status and Idempotency-Replayed on replay', async () => {
    const controllerDto: CreateEnrollmentRequestDto = {
      studentId: '22222222-2222-4222-8222-222222222222',
      vacancyId: '33333333-3333-4333-8333-333333333333',
      enrollmentTypeId: '44444444-4444-4444-8444-444444444444',
    };
    const controller = Object.create(EnrollmentCatalogController.prototype) as EnrollmentCatalogController;
    const execute = asyncMock<
      [CreateEnrollmentRequestDto, string, string | undefined],
      IdempotentOutcome
    >(async () => ({ status: 409, body: { code: 'BUSINESS_CONFLICT' }, replayed: true }));
    const internals = controller as unknown as {
      createEnrollmentRequest: { execute: typeof execute };
    };
    internals.createEnrollmentRequest = { execute };

    const status = jest.fn<(statusCode: number) => Response>();
    const setHeader = jest.fn<(name: string, value: string) => Response>();
    const response = { status, setHeader } as unknown as Response;
    const user = { id: 'authenticated-user' } as Parameters<EnrollmentCatalogController['createRequest']>[1];
    const result = await controller.createRequest(controllerDto, user, 'request-abc-123', response);

    expect(status).toHaveBeenCalledWith(409);
    expect(setHeader).toHaveBeenCalledWith('Idempotency-Replayed', 'true');
    expect(result).toEqual({ code: 'BUSINESS_CONFLICT' });
  });
});
