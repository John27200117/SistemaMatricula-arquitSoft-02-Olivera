import { jest } from '@jest/globals';
import { GetEnrollmentRequestByIdUseCase } from './get-enrollment-request-by-id.use-case.js';
import { GetOwnEnrollmentRequestUseCase } from './get-own-enrollment-request.use-case.js';
import { GetEnrollmentRequestsUseCase } from './get-enrollment-requests.use-case.js';
import { GetOwnEnrollmentRequestsUseCase } from './get-own-enrollment-requests.use-case.js';
import { GetVacanciesUseCase } from './get-vacancies.use-case.js';
import type { EnrollmentCatalogRepository } from '../domain/enrollment-catalog.repository.js';
import type { PrismaService } from '../../../shared/infrastructure/prisma.service.js';

describe('sensitive and transactional read boundaries', () => {
  it('queries vacancies from the repository on every call instead of caching availability', async () => {
    const findVacancies = jest.fn<EnrollmentCatalogRepository['findVacancies']>()
      .mockResolvedValue([]);
    const repository = { findVacancies } as unknown as EnrollmentCatalogRepository;
    const useCase = new GetVacanciesUseCase(repository);

    await useCase.execute();
    await useCase.execute();

    expect(findVacancies).toHaveBeenCalledTimes(2);
  });

  it('queries administrative request lists directly on each call', async () => {
    const findMany = jest.fn<() => Promise<never[]>>().mockResolvedValue([]);
    const prisma = { enrollmentRequest: { findMany } } as unknown as PrismaService;
    const useCase = new GetEnrollmentRequestsUseCase(prisma);

    await useCase.execute();
    await useCase.execute();

    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it('queries own requests directly on each call', async () => {
    const findMany = jest.fn<() => Promise<never[]>>().mockResolvedValue([]);
    const prisma = { enrollmentRequest: { findMany } } as unknown as PrismaService;
    const useCase = new GetOwnEnrollmentRequestsUseCase(prisma);

    await useCase.execute('guardian-id');
    await useCase.execute('guardian-id');

    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it('queries each administrative expediente directly instead of caching it', async () => {
    const findUnique = jest.fn<(args: unknown) => Promise<null>>().mockResolvedValue(null);
    const prisma = { enrollmentRequest: { findUnique } } as unknown as PrismaService;
    const useCase = new GetEnrollmentRequestByIdUseCase(prisma);

    await expect(useCase.execute('request-id')).rejects.toThrow('La solicitud no existe.');
    await expect(useCase.execute('request-id')).rejects.toThrow('La solicitud no existe.');

    expect(findUnique).toHaveBeenCalledTimes(2);
  });

  it('queries the apoderado own-request detail directly on every call', async () => {
    const findFirst = jest.fn<(...args: unknown[]) => Promise<null>>().mockResolvedValue(null);
    const prisma = { enrollmentRequest: { findFirst } } as unknown as PrismaService;
    const useCase = new GetOwnEnrollmentRequestUseCase(prisma);

    await expect(useCase.execute('request-id', 'guardian-id')).rejects.toThrow();
    await expect(useCase.execute('request-id', 'guardian-id')).rejects.toThrow();

    expect(findFirst).toHaveBeenCalledTimes(2);
  });
});
