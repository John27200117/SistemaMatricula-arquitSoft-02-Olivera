import { jest } from '@jest/globals';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ResubmitEnrollmentRequestUseCase } from './resubmit-enrollment-request.use-case.js';

describe('ResubmitEnrollmentRequestUseCase', () => {
  let useCase: ResubmitEnrollmentRequestUseCase;
  let prismaMock: any;
  let requestRecord: any;
  let applicantRecord: any;

  beforeEach(() => {
    requestRecord = {
      id: 'request-test-id',
      requestKind: 'NEW_STUDENT',
      studentId: null,
      submittedByUserId: 'guardian-test-id',
      status: 'OBSERVADA',
    };
    applicantRecord = {
      submittedData: {
        givenNames: 'Nombre anterior',
        paternalSurname: 'Gonzales',
        disability: { declared: false },
      },
    };
    prismaMock = {
      enrollmentRequest: {
        findUnique: jest.fn<(...args: any[]) => Promise<any>>().mockResolvedValue(requestRecord),
        updateMany: jest.fn<(...args: any[]) => Promise<any>>().mockResolvedValue({ count: 1 }),
      },
      enrollmentRequestApplicant: {
        findUnique: jest.fn<(...args: any[]) => Promise<any>>().mockResolvedValue(applicantRecord),
        update: jest.fn<(...args: any[]) => Promise<any>>().mockImplementation(async ({ data }: any) => {
          applicantRecord = { ...applicantRecord, ...data };
          return applicantRecord;
        }),
      },
      guardianStudent: {
        findUnique: jest.fn<(...args: any[]) => Promise<any>>().mockResolvedValue({ guardianUserId: 'guardian-test-id', studentId: 'student-test-id' }),
      },
      requestReview: {
        create: jest.fn<(...args: any[]) => Promise<any>>().mockResolvedValue({ id: 'review-id', action: 'SUBSANADA' }),
      },
      $transaction: jest.fn(),
    };
    prismaMock.$transaction.mockImplementation(async (callback: any) => callback(prismaMock));
    useCase = new ResubmitEnrollmentRequestUseCase(prismaMock);
  });

  it('updates NEW_STUDENT data, preserves its prior value in server history, and records SUBSANADA', async () => {
    const result = await useCase.execute('request-test-id', 'guardian-test-id', {
      paternalSurname: 'González',
    });

    expect(result).toMatchObject({ previousStatus: 'OBSERVADA', currentStatus: 'PENDIENTE' });
    expect(prismaMock.enrollmentRequestApplicant.update).toHaveBeenCalledTimes(1);
    const saved = prismaMock.enrollmentRequestApplicant.update.mock.calls[0]![0].data.submittedData;
    expect(saved).toMatchObject({
      givenNames: 'Nombre anterior',
      paternalSurname: 'González',
      disability: { declared: false },
      changeHistory: [expect.objectContaining({
        field: 'paternalSurname',
        previousValue: 'Gonzales',
        newValue: 'González',
        changedBy: 'guardian-test-id',
      })],
    });
    expect(new Date(saved.changeHistory[0].changedAt).toISOString()).toBe(saved.changeHistory[0].changedAt);
    expect(prismaMock.enrollmentRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 'request-test-id', submittedByUserId: 'guardian-test-id', status: 'OBSERVADA' },
      data: { status: 'PENDIENTE' },
    });
    expect(prismaMock.requestReview.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        requestId: 'request-test-id',
        actorUserId: 'guardian-test-id',
        action: 'SUBSANADA',
      }),
    });
    expect(prismaMock.guardianStudent.findUnique).not.toHaveBeenCalled();
  });

  it('does not accept a client-supplied changeHistory', async () => {
    await useCase.execute('request-test-id', 'guardian-test-id', {
      givenNames: 'Actualizado',
      changeHistory: [{ field: 'documentNumber', previousValue: 'forged' }],
    } as any);
    const saved = prismaMock.enrollmentRequestApplicant.update.mock.calls[0]![0].data.submittedData;
    expect(saved.changeHistory).toHaveLength(1);
    expect(saved.changeHistory[0].field).toBe('givenNames');
  });

  it('rejects NEW_STUDENT resubmission without corrected applicant data', async () => {
    await expect(useCase.execute('request-test-id', 'guardian-test-id')).rejects.toBeInstanceOf(BadRequestException);
    expect(prismaMock.enrollmentRequest.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.requestReview.create).not.toHaveBeenCalled();
  });

  it('rejects a different apoderado before reading or updating the applicant', async () => {
    requestRecord.submittedByUserId = 'owner-id';
    await expect(useCase.execute('request-test-id', 'other-user', { givenNames: 'No autorizado' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(prismaMock.enrollmentRequestApplicant.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.enrollmentRequestApplicant.update).not.toHaveBeenCalled();
    expect(prismaMock.enrollmentRequest.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a nonexistent request', async () => {
    prismaMock.enrollmentRequest.findUnique.mockResolvedValue(null);
    await expect(useCase.execute('missing', 'guardian-test-id', { givenNames: 'X' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it.each(['APROBADA', 'RECHAZADA'])('rejects a terminal %s request without changing data', async (status) => {
    requestRecord.status = status;
    await expect(useCase.execute('request-test-id', 'guardian-test-id', { givenNames: 'Cambio' })).rejects.toBeInstanceOf(ConflictException);
    expect(prismaMock.enrollmentRequestApplicant.update).not.toHaveBeenCalled();
    expect(prismaMock.enrollmentRequest.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.requestReview.create).not.toHaveBeenCalled();
  });

  it('keeps RATIFICATION behavior and requires GuardianStudent without updating Applicant', async () => {
    requestRecord = { ...requestRecord, requestKind: 'RATIFICATION', studentId: 'student-test-id' };
    prismaMock.enrollmentRequest.findUnique.mockResolvedValue(requestRecord);
    const result = await useCase.execute('request-test-id', 'guardian-test-id');

    expect(result.currentStatus).toBe('PENDIENTE');
    expect(prismaMock.guardianStudent.findUnique).toHaveBeenCalledWith({
      where: { guardianUserId_studentId: { guardianUserId: 'guardian-test-id', studentId: 'student-test-id' } },
    });
    expect(prismaMock.enrollmentRequestApplicant.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.enrollmentRequestApplicant.update).not.toHaveBeenCalled();
  });

  it('rejects RATIFICATION when the GuardianStudent link is missing', async () => {
    prismaMock.enrollmentRequest.findUnique.mockResolvedValue({ ...requestRecord, requestKind: 'RATIFICATION', studentId: 'student-test-id' });
    prismaMock.guardianStudent.findUnique.mockResolvedValue(null);
    await expect(useCase.execute('request-test-id', 'guardian-test-id')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prismaMock.enrollmentRequest.updateMany).not.toHaveBeenCalled();
  });

  it('propagates a later failure so the encompassing transaction can roll back earlier writes', async () => {
    const state = {
      status: 'OBSERVADA',
      submittedData: structuredClone(applicantRecord.submittedData),
      reviews: [] as unknown[],
    };
    prismaMock.enrollmentRequestApplicant.update.mockImplementation(async ({ data }: any) => {
      state.submittedData = data.submittedData;
      return { submittedData: state.submittedData };
    });
    prismaMock.enrollmentRequest.updateMany.mockImplementation(async () => {
      state.status = 'PENDIENTE';
      return { count: 1 };
    });
    prismaMock.requestReview.create.mockRejectedValue(new Error('review write failed'));
    prismaMock.$transaction.mockImplementation(async (callback: any) => {
      const before = structuredClone(state);
      try {
        return await callback(prismaMock);
      } catch (error) {
        Object.assign(state, before);
        throw error;
      }
    });

    await expect(useCase.execute('request-test-id', 'guardian-test-id', { givenNames: 'Nuevo' })).rejects.toThrow('review write failed');
    expect(state.status).toBe('OBSERVADA');
    expect(state.submittedData).toEqual({
      givenNames: 'Nombre anterior', paternalSurname: 'Gonzales', disability: { declared: false },
    });
    expect(state.reviews).toHaveLength(0);
  });

  it('does not write review or status when the conditional transition loses a race', async () => {
    prismaMock.enrollmentRequest.updateMany.mockResolvedValue({ count: 0 });
    await expect(useCase.execute('request-test-id', 'guardian-test-id', { givenNames: 'Nuevo' })).rejects.toBeInstanceOf(ConflictException);
    expect(prismaMock.requestReview.create).not.toHaveBeenCalled();
  });
});
