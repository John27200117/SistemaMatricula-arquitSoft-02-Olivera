import { jest } from '@jest/globals';
import { CreateTransferEnrollmentRequestUseCase } from './create-transfer-enrollment-request.use-case.js';

describe('CreateTransferEnrollmentRequestUseCase', () => {
  let useCase: CreateTransferEnrollmentRequestUseCase;
  let tx: any;
  const dto = {
    vacancyId: 'vacancy-1', enrollmentTypeId: 'type-transfer', transferOriginInstitution: 'Colegio ficticio',
    applicant: { givenNames: 'Postulante ficticio', identityDocuments: [{ documentType: 'DNI', documentNumber: '00000001' }] },
  } as any;

  beforeEach(() => {
    tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'claim-1' }] as never),
      idempotencyRecord: {
        findUnique: jest.fn(),
        update: jest.fn().mockResolvedValue({} as never),
      },
      enrollmentType: { findUnique: jest.fn().mockResolvedValue({ id: 'type-transfer', code: 'TRASLADO', isActive: true } as never) },
      vacancy: { findUnique: jest.fn().mockResolvedValue({ id: 'vacancy-1', periodId: 'period-2027', gradeId: 'grade-1' } as never) },
      requirementSet: { findFirst: jest.fn().mockResolvedValue({ id: 'set-transfer', items: [{ id: 'item-1' }] } as never) },
      enrollmentRequest: { create: jest.fn().mockResolvedValue({ id: 'request-1', requestKind: 'TRANSFER', studentId: null } as never) },
      enrollmentRequestApplicant: { create: jest.fn().mockResolvedValue({} as never) },
    };
    const prisma = { $transaction: jest.fn(async (callback: (client: any) => Promise<unknown>) => callback(tx)) };
    useCase = new CreateTransferEnrollmentRequestUseCase(prisma as any);
  });

  it('creates a provisional transfer request with origin and grade, without Student or Enrollment', async () => {
    const outcome = await useCase.execute(dto, 'guardian-1', 'transfer-key-123');
    expect(outcome.status).toBe(201);
    expect(tx.enrollmentRequest.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        requestKind: 'TRANSFER', studentId: null, vacancyId: 'vacancy-1', gradeId: 'grade-1',
        transferOriginInstitution: 'Colegio ficticio', periodId: 'period-2027', requirementSetId: 'set-transfer',
      }),
    }));
    expect(tx.enrollmentRequestApplicant.create).toHaveBeenCalledTimes(1);
    expect(tx.student).toBeUndefined();
    expect(tx.enrollment).toBeUndefined();
  });

  it('rejects a different or inactive enrollment type', async () => {
    tx.enrollmentType.findUnique.mockResolvedValue({ id: 'type-transfer', code: 'RATIFICACION', isActive: true });
    await expect(useCase.execute(dto, 'guardian-1', 'transfer-key-123')).resolves.toMatchObject({ status: 400 });
    expect(tx.enrollmentRequest.create).not.toHaveBeenCalled();
  });

  it('does not create requests with an empty published requirement set', async () => {
    tx.requirementSet.findFirst.mockResolvedValue({ id: 'set-transfer', items: [] });
    await expect(useCase.execute(dto, 'guardian-1', 'transfer-key-123')).resolves.toMatchObject({ status: 400 });
    expect(tx.enrollmentRequest.create).not.toHaveBeenCalled();
  });

  it('requires an idempotency key and a nonblank origin institution', async () => {
    await expect(useCase.execute(dto, 'guardian-1')).rejects.toMatchObject({ status: 400 });
    await expect(useCase.execute({ ...dto, transferOriginInstitution: '   ' }, 'guardian-1', 'transfer-key-123'))
      .rejects.toMatchObject({ status: 400 });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });
});
