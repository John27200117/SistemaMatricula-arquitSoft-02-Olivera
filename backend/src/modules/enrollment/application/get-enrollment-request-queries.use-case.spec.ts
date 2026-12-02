import { NotFoundException } from '@nestjs/common';
import { jest } from '@jest/globals';
import type { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import { GetEnrollmentRequestByIdUseCase } from './get-enrollment-request-by-id.use-case.js';
import { GetEnrollmentRequestsUseCase } from './get-enrollment-requests.use-case.js';

describe('Enrollment request administrative queries', () => {
  let findUnique: jest.Mock<(...args: any[]) => Promise<unknown>>;
  let findMany: jest.Mock<(...args: any[]) => Promise<unknown[]>>;
  let detail: GetEnrollmentRequestByIdUseCase;
  let list: GetEnrollmentRequestsUseCase;

  beforeEach(() => {
    findUnique = jest.fn<(...args: any[]) => Promise<unknown>>();
    findMany = jest.fn<(...args: any[]) => Promise<unknown[]>>();
    const prisma = {
      enrollmentRequest: { findUnique, findMany },
    };
    detail = new GetEnrollmentRequestByIdUseCase(prisma as unknown as PrismaService);
    list = new GetEnrollmentRequestsUseCase(prisma as unknown as PrismaService);
  });

  it('returns provisional applicant, documents, review history, vacancy and period for NEW_STUDENT', async () => {
    const record = {
      id: 'request-new', requestKind: 'NEW_STUDENT', studentId: null,
      applicant: { submittedData: { givenNames: 'Postulante', disability: { declared: true } } },
      student: null,
      documents: [{ id: 'doc-1', category: 'disability', version: 1 }],
      reviews: [{ id: 'review-1', action: 'OBSERVED', comment: 'Comentario', createdAt: new Date() }],
      vacancy: { id: 'vacancy-1', grade: { displayName: 'Grado' }, section: { displayName: 'A' } },
      academicPeriod: { id: 'period-1', academicYear: 2027 },
    };
    findUnique.mockResolvedValue(record);

    await expect(detail.execute('request-new')).resolves.toBe(record);
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'request-new' },
      select: expect.objectContaining({
        requestKind: true,
        applicant: expect.objectContaining({ select: expect.objectContaining({ submittedData: true }) }),
        documents: expect.any(Object), reviews: expect.any(Object),
        vacancy: expect.any(Object), academicPeriod: expect.any(Object),
      }),
    }));
  });

  it('returns Student data for RATIFICATION', async () => {
    const record = { id: 'request-ratification', requestKind: 'RATIFICATION', studentId: 'student-1', student: { givenNames: 'Estudiante' }, applicant: null };
    findUnique.mockResolvedValue(record);
    await expect(detail.execute('request-ratification')).resolves.toBe(record);
  });

  it('supports legacy requests with null requestKind', async () => {
    const record = { id: 'request-legacy', requestKind: null, studentId: 'student-legacy', student: { givenNames: 'Legado' }, applicant: null };
    findUnique.mockResolvedValue(record);
    await expect(detail.execute('request-legacy')).resolves.toBe(record);
  });

  it('throws NotFoundException for an unknown request', async () => {
    findUnique.mockResolvedValue(null);
    await expect(detail.execute('missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns request kind and only a basic applicant name in the list', async () => {
    findMany.mockResolvedValue([{
      id: 'request-new', requestKind: 'NEW_STUDENT', student: null,
      applicant: { submittedData: {
        givenNames: 'Ana', paternalSurname: 'Pérez', maternalSurname: 'López',
        documentNumber: 'sensitive-document-number', disability: { declared: true }, address: 'private address',
      } },
    }]);

    const result = await list.execute();
    expect(result).toEqual([expect.objectContaining({
      requestKind: 'NEW_STUDENT', applicant: { name: 'Ana Pérez López' },
    })]);
    expect(JSON.stringify(result)).not.toContain('sensitive-document-number');
    expect(JSON.stringify(result)).not.toContain('disability');
    expect(JSON.stringify(result)).not.toContain('private address');
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({ requestKind: true, applicant: expect.any(Object) }),
    }));
  });

  it('uses Student name and does not fabricate an applicant for an existing student request', async () => {
    findMany.mockResolvedValue([{
      id: 'request-existing', requestKind: 'RATIFICATION', student: { givenNames: 'Luis', paternalSurname: 'Quispe', maternalSurname: null }, applicant: null,
    }]);
    await expect(list.execute()).resolves.toEqual([
      expect.objectContaining({ requestKind: 'RATIFICATION', student: { givenNames: 'Luis', paternalSurname: 'Quispe', maternalSurname: null }, applicant: null }),
    ]);
  });
});
