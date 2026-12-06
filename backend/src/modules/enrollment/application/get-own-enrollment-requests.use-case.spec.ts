import { jest } from '@jest/globals';
import type { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import { GetOwnEnrollmentRequestsUseCase } from './get-own-enrollment-requests.use-case.js';

describe('GetOwnEnrollmentRequestsUseCase', () => {
  const guardianId = 'guardian-internal-id';
  let findMany: jest.Mock<(...args: any[]) => Promise<any[]>>;
  let useCase: GetOwnEnrollmentRequestsUseCase;

  beforeEach(() => {
    findMany = jest.fn<(...args: any[]) => Promise<any[]>>();
    useCase = new GetOwnEnrollmentRequestsUseCase({
      enrollmentRequest: { findMany },
    } as unknown as PrismaService);
  });

  it('filters by the authenticated submitter and returns a minimal private summary ordered newest first', async () => {
    const createdAt = new Date('2026-12-01T10:00:00.000Z');
    findMany.mockResolvedValue([{
      id: 'request-1', requestKind: 'NEW_STUDENT', studentId: null, status: 'OBSERVADA',
      createdAt, updatedAt: createdAt, student: null,
      applicant: { submittedData: {
        givenNames: 'Postulante', paternalSurname: 'Prueba', documentNumber: 'sensitive-number',
        address: 'private address', disability: { declared: true }, changeHistory: [{ previousValue: 'old' }],
      } },
      academicPeriod: { academicYear: 2027 },
      vacancy: {
        grade: { displayName: '1.º grado', educationLevel: { displayName: 'Primaria' } },
        section: { displayName: 'A' },
      },
    }]);

    const result = await useCase.execute(guardianId);

    expect(findMany).toHaveBeenCalledWith({
      where: { submittedByUserId: guardianId },
      select: expect.objectContaining({
        id: true, status: true, createdAt: true, requestKind: true,
        applicant: expect.objectContaining({ select: { submittedData: true } }),
      }),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    expect(result).toEqual([expect.objectContaining({
      id: 'request-1', requestKind: 'NEW_STUDENT', status: 'OBSERVADA',
      applicant: { name: 'Postulante Prueba' }, academicYear: 2027,
      educationLevelName: 'Primaria', gradeName: '1.º grado', sectionName: 'A',
    })]);
    expect(JSON.stringify(result)).not.toContain('sensitive-number');
    expect(JSON.stringify(result)).not.toContain('private address');
    expect(JSON.stringify(result)).not.toContain('changeHistory');
    expect(JSON.stringify(result)).not.toContain('disability');
  });

  it('returns an empty list when the authenticated apoderado has no requests', async () => {
    findMany.mockResolvedValue([]);
    await expect(useCase.execute(guardianId)).resolves.toEqual([]);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { submittedByUserId: guardianId },
    }));
  });

  it('uses the linked Student name for ratification and legacy requests', async () => {
    findMany.mockResolvedValue([{
      id: 'request-ratification', requestKind: 'RATIFICATION', studentId: 'student-1',
      status: 'EN_REVISION', createdAt: new Date(), updatedAt: new Date(),
      student: { givenNames: 'Estudiante', paternalSurname: 'Demo', maternalSurname: null },
      applicant: null, academicPeriod: { academicYear: 2027 },
      vacancy: { grade: { displayName: 'Grado', educationLevel: { displayName: 'Nivel' } }, section: { displayName: 'B' } },
    }]);
    await expect(useCase.execute(guardianId)).resolves.toEqual([
      expect.objectContaining({ student: { name: 'Estudiante Demo' }, applicant: null }),
    ]);
  });
});
