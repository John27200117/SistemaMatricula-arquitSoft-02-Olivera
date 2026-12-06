import { jest } from '@jest/globals';
import type { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import type { CreateNewStudentEnrollmentRequestDto } from '../presentation/dto/create-new-student-enrollment-request.dto.js';
import {
  CreateNewStudentEnrollmentRequestUseCase,
  createNewStudentRequestFingerprint,
} from './create-new-student-enrollment-request.use-case.js';

const userId = '11111111-1111-4111-8111-111111111111';
const vacancyId = '33333333-3333-4333-8333-333333333333';
const enrollmentTypeId = '44444444-4444-4444-8444-444444444444';
const dto: CreateNewStudentEnrollmentRequestDto = {
  vacancyId,
  enrollmentTypeId,
  applicant: {
    givenNames: 'Estudiante de prueba',
    identityDocuments: [{ documentType: 'declarado', documentNumber: '123' }],
    disability: { declared: false },
  },
};

describe('CreateNewStudentEnrollmentRequestUseCase', () => {
  let useCase: CreateNewStudentEnrollmentRequestUseCase;
  let claimRows: Array<{ id: string }>;
  let storedRecord: {
    requestFingerprint: string;
    processingStatus: string;
    responseStatus: number | null;
    responseBody: unknown | null;
  } | null;
  let tx: Record<string, any>;
  let prisma: { $transaction: jest.Mock<(...args: any[]) => Promise<unknown>> };

  beforeEach(() => {
    claimRows = [{ id: 'claim-id' }];
    storedRecord = null;
    tx = {
      $queryRaw: jest.fn(async () => claimRows),
      idempotencyRecord: {
        findUnique: jest.fn(async () => storedRecord),
        update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          storedRecord = { ...(storedRecord ?? { requestFingerprint: '', processingStatus: '', responseStatus: null, responseBody: null }), ...data } as typeof storedRecord;
        }),
      },
      enrollmentType: { findUnique: jest.fn(async () => ({ id: enrollmentTypeId, code: 'MATRICULA_NUEVA', isActive: true })) },
      vacancy: { findUnique: jest.fn(async () => ({ id: vacancyId, periodId: 'period-id', capacity: 10, occupiedCount: 0 })) },
      requirementSet: { findFirst: jest.fn(async () => ({ id: 'requirement-set-id' })) },
      enrollmentRequest: {
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          id: 'request-id', ...data, createdAt: new Date('2026-12-01T00:00:00Z'),
        })),
      },
      enrollmentRequestApplicant: { create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => data) },
      student: { create: jest.fn() },
      guardianStudent: { create: jest.fn() },
      enrollment: { create: jest.fn() },
    };
    prisma = {
      $transaction: jest.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    useCase = new CreateNewStudentEnrollmentRequestUseCase(prisma as unknown as PrismaService);
  });

  it('creates a pending NEW_STUDENT request and its applicant in one transaction', async () => {
    const result = await useCase.execute(dto, userId, 'new-student-123');

    expect(result.status).toBe(201);
    expect(result.replayed).toBe(false);
    expect(tx.enrollmentRequest.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        requestKind: 'NEW_STUDENT', studentId: null, submittedByUserId: userId,
        vacancyId, periodId: 'period-id', requirementSetId: 'requirement-set-id', status: 'PENDIENTE',
      }),
    }));
    expect(tx.enrollmentRequestApplicant.create).toHaveBeenCalledWith({
      data: { requestId: 'request-id', submittedData: dto.applicant },
    });
    expect(tx.idempotencyRecord.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ processingStatus: 'COMPLETED', responseStatus: 201 }),
    }));
    expect(tx.student.create).not.toHaveBeenCalled();
    expect(tx.guardianStudent.create).not.toHaveBeenCalled();
    expect(tx.enrollment.create).not.toHaveBeenCalled();
  });

  it('rejects a missing vacancy', async () => {
    tx.vacancy.findUnique.mockResolvedValue(null);
    await expect(useCase.execute(dto, userId, 'new-student-123')).resolves.toMatchObject({ status: 404, replayed: false });
    expect(tx.enrollmentRequest.create).not.toHaveBeenCalled();
  });

  it('rejects a vacancy without availability', async () => {
    tx.vacancy.findUnique.mockResolvedValue({ id: vacancyId, periodId: 'period-id', capacity: 1, occupiedCount: 1 });
    await expect(useCase.execute(dto, userId, 'new-student-123')).resolves.toMatchObject({ status: 409, replayed: false });
    expect(tx.enrollmentRequest.create).not.toHaveBeenCalled();
  });

  it('rejects an inactive enrollment type', async () => {
    tx.enrollmentType.findUnique.mockResolvedValue({ id: enrollmentTypeId, isActive: false });
    await expect(useCase.execute(dto, userId, 'new-student-123')).resolves.toMatchObject({ status: 400, replayed: false });
    expect(tx.enrollmentRequest.create).not.toHaveBeenCalled();
  });

  it('replays the same stored result and does not create twice', async () => {
    claimRows = [];
    const response = { id: 'previous-request' };
    storedRecord = {
      requestFingerprint: createNewStudentRequestFingerprint(dto),
      processingStatus: 'COMPLETED', responseStatus: 201, responseBody: response,
    };
    tx.idempotencyRecord.findUnique.mockImplementation(async () => storedRecord);

    const result = await useCase.execute(dto, userId, 'new-student-123');
    expect(result).toEqual({ status: 201, body: response, replayed: true });
    expect(tx.enrollmentRequest.create).not.toHaveBeenCalled();
  });

  it('rejects reuse of a key when applicant content differs', async () => {
    claimRows = [];
    storedRecord = {
      requestFingerprint: createNewStudentRequestFingerprint(dto),
      processingStatus: 'COMPLETED', responseStatus: 201, responseBody: {},
    };
    tx.idempotencyRecord.findUnique.mockImplementation(async () => storedRecord);
    const changed = { ...dto, applicant: { ...dto.applicant, givenNames: 'Otro' } };
    await expect(useCase.execute(changed, userId, 'new-student-123')).rejects.toMatchObject({ status: 409 });
    expect(tx.enrollmentRequest.create).not.toHaveBeenCalled();
  });

  it('normalizes UUID casing and hashes changed applicant data differently', () => {
    expect(createNewStudentRequestFingerprint(dto)).toBe(createNewStudentRequestFingerprint({
      ...dto, vacancyId: vacancyId.toUpperCase(), enrollmentTypeId: enrollmentTypeId.toUpperCase(),
    }));
    expect(createNewStudentRequestFingerprint(dto)).not.toBe(createNewStudentRequestFingerprint({
      ...dto, applicant: { ...dto.applicant, givenNames: 'Otro' },
    }));
  });

  it('lets technical errors escape so the surrounding transaction can roll back', async () => {
    tx.enrollmentRequestApplicant.create.mockRejectedValue(new Error('database failure'));
    await expect(useCase.execute(dto, userId, 'new-student-123')).rejects.toThrow('database failure');
    expect(tx.idempotencyRecord.update).not.toHaveBeenCalled();
  });
});
