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

  it('returns OBSERVADA and SUBSANADA reviews chronologically without administrative actor data', async () => {
    const result = {
      id: requestId,
      requestKind: 'NEW_STUDENT',
      applicant: { submittedData: { givenNames: 'Postulante' } },
      reviews: [
        { action: 'OBSERVADA', comment: 'Corregir dato', createdAt: new Date('2026-01-01T10:00:00Z') },
        { action: 'SUBSANADA', comment: 'Se volvió a presentar la solicitud.', createdAt: new Date('2026-01-01T11:00:00Z') },
      ],
    };
    findFirst.mockResolvedValue(result);

    await expect(useCase.execute(requestId, guardianId)).resolves.toBe(result);
    expect(result.reviews.map(({ action }) => action)).toEqual([
      'OBSERVADA',
      'SUBSANADA',
    ]);
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: requestId, submittedByUserId: guardianId },
      select: expect.objectContaining({
        applicant: expect.any(Object),
        reviews: {
          where: { action: { in: ['OBSERVADA', 'SUBSANADA'] } },
          select: { action: true, comment: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
        },
      }),
    });
  });

  it('returns an empty review history when the request has no relevant reviews', async () => {
    findFirst.mockResolvedValue({ id: requestId, reviews: [] });

    await expect(useCase.execute(requestId, guardianId)).resolves.toMatchObject({ reviews: [] });
  });

  it('returns several observation and resubmission rounds in chronological order', async () => {
    const reviews = [
      { action: 'OBSERVADA', comment: 'Primera observación', createdAt: new Date('2026-01-01T10:00:00Z') },
      { action: 'SUBSANADA', comment: 'Primera subsanación', createdAt: new Date('2026-01-01T11:00:00Z') },
      { action: 'OBSERVADA', comment: 'Segunda observación', createdAt: new Date('2026-01-01T12:00:00Z') },
      { action: 'SUBSANADA', comment: 'Segunda subsanación', createdAt: new Date('2026-01-01T13:00:00Z') },
    ];
    findFirst.mockResolvedValue({ id: requestId, reviews });

    const result = await useCase.execute(requestId, guardianId);

    expect(result.reviews).toEqual(reviews);
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: requestId, submittedByUserId: guardianId },
      select: expect.objectContaining({
        reviews: expect.objectContaining({
          where: { action: { in: ['OBSERVADA', 'SUBSANADA'] } },
          orderBy: { createdAt: 'asc' },
        }),
      }),
    }));
  });

  it('does not disclose whether a request exists when it belongs to another user', async () => {
    findFirst.mockResolvedValue(null);
    await expect(useCase.execute(requestId, 'another-guardian')).rejects.toBeInstanceOf(NotFoundException);
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: requestId, submittedByUserId: 'another-guardian' },
    }));
  });
});
