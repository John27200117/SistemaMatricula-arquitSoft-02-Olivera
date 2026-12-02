import { jest } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import { GetOwnEnrollmentRequestUseCase } from './get-own-enrollment-request.use-case.js';

describe('GetOwnEnrollmentRequestUseCase', () => {
  const requestId = 'request-id';
  const guardianId = 'guardian-id';
  let findFirst: jest.Mock<(...args: any[]) => Promise<any>>;
  let useCase: GetOwnEnrollmentRequestUseCase;

  beforeEach(() => {
    findFirst = jest.fn<(...args: any[]) => Promise<any>>();
    useCase = new GetOwnEnrollmentRequestUseCase({
      enrollmentRequest: { findFirst },
    } as unknown as PrismaService);
  });

  it('queries by both request id and authenticated submitter and returns only OBSERVADA reviews', async () => {
    const result = {
      id: requestId,
      requestKind: 'NEW_STUDENT',
      applicant: { submittedData: { givenNames: 'Postulante' } },
      reviews: [{ comment: 'Corregir dato', createdAt: new Date() }],
    };
    findFirst.mockResolvedValue(result);

    await expect(useCase.execute(requestId, guardianId)).resolves.toBe(result);
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: requestId, submittedByUserId: guardianId },
      select: expect.objectContaining({
        applicant: expect.any(Object),
        reviews: expect.objectContaining({ where: { action: 'OBSERVADA' } }),
      }),
    });
  });

  it('does not disclose whether a request exists when it belongs to another user', async () => {
    findFirst.mockResolvedValue(null);
    await expect(useCase.execute(requestId, 'another-guardian')).rejects.toBeInstanceOf(NotFoundException);
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: requestId, submittedByUserId: 'another-guardian' },
    }));
  });
});
