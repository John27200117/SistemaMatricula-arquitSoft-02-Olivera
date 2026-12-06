import { jest } from '@jest/globals';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { GetHistoricalDisabilityClassificationsUseCase } from './get-historical-disability-classifications.use-case.js';
import { ActivateDisabilityPriorityPolicyUseCase } from './activate-disability-priority-policy.use-case.js';
import { GetDisabilityPriorityPolicyUseCase } from './get-disability-priority-policy.use-case.js';

const asyncMock = () => jest.fn<(...args: any[]) => Promise<any>>();

describe('historical disability classification list and activation gate', () => {
  it('lists only approved 2027 enrollment rows whose classification remains NULL', async () => {
    const prisma = {
      academicPeriod: { findUnique: asyncMock().mockResolvedValue({ id: 'period-1', academicYear: 2027 }) },
      enrollment: { findMany: asyncMock().mockResolvedValue([{ id: 'enrollment-1', requestId: 'request-1' }]) },
    };
    const result = await new GetHistoricalDisabilityClassificationsUseCase(prisma as any).execute('period-1');
    expect(result).toHaveLength(1);
    expect(prisma.enrollment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { periodId: 'period-1', disabilityPriorityEligible: null, request: { status: 'APROBADA' } },
    }));
  });

  it('reports unclassified history as a blocker and refuses policy activation', async () => {
    const tx = {
      userRole: { findFirst: asyncMock().mockResolvedValue({ userId: 'admin-1' }) },
      $queryRaw: asyncMock().mockResolvedValue([{ id: 'period-1', academicYear: 2027 }]),
      disabilityPriorityPolicy: { findUnique: asyncMock().mockResolvedValue({ periodId: 'period-1', enabled: false }), updateMany: asyncMock() },
      enrollment: { count: asyncMock().mockResolvedValue(2) },
    };
    const prisma = { $transaction: jest.fn(async (callback: (client: any) => Promise<unknown>) => callback(tx)) };
    await expect(new ActivateDisabilityPriorityPolicyUseCase(prisma as any).execute('period-1', 'admin-1')).rejects.toThrow(ConflictException);
    expect(tx.disabilityPriorityPolicy.updateMany).not.toHaveBeenCalled();
  });

  it('refuses activation if already-classified rows exceed two in a classroom', async () => {
    const tx = {
      userRole: { findFirst: asyncMock().mockResolvedValue({ userId: 'admin-1' }) },
      $queryRaw: asyncMock().mockResolvedValueOnce([{ id: 'period-1', academicYear: 2027 }]).mockResolvedValueOnce([{ count: 1 }]),
      disabilityPriorityPolicy: { findUnique: asyncMock().mockResolvedValue({ periodId: 'period-1', enabled: false }), updateMany: asyncMock() },
      enrollment: { count: asyncMock().mockResolvedValue(0) },
    };
    const prisma = { $transaction: jest.fn(async (callback: (client: any) => Promise<unknown>) => callback(tx)) };
    await expect(new ActivateDisabilityPriorityPolicyUseCase(prisma as any).execute('period-1', 'admin-1')).rejects.toThrow(ConflictException);
    expect(tx.disabilityPriorityPolicy.updateMany).not.toHaveBeenCalled();
  });

  it('activates only after every enrollment is classified and every classroom is within the limit', async () => {
    const tx = {
      userRole: { findFirst: asyncMock().mockResolvedValue({ userId: 'admin-1' }) },
      $queryRaw: asyncMock().mockResolvedValueOnce([{ id: 'period-1', academicYear: 2027 }]).mockResolvedValueOnce([{ count: 0 }]),
      disabilityPriorityPolicy: { findUnique: asyncMock().mockResolvedValue({ periodId: 'period-1', enabled: false }), updateMany: asyncMock().mockResolvedValue({ count: 1 }) },
      enrollment: { count: asyncMock().mockResolvedValue(0) },
    };
    const prisma = { $transaction: jest.fn(async (callback: (client: any) => Promise<unknown>) => callback(tx)) };
    await expect(new ActivateDisabilityPriorityPolicyUseCase(prisma as any).execute('period-1', 'admin-1')).resolves.toMatchObject({ enabled: true, enabledByUserId: 'admin-1' });
    expect(tx.disabilityPriorityPolicy.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ enabled: true, enabledByUserId: 'admin-1' }) }));
  });

  it('turns a serializable activation race into a conflict response', async () => {
    const prisma = { $transaction: asyncMock().mockRejectedValue({ code: 'P2034' }) };
    await expect(new ActivateDisabilityPriorityPolicyUseCase(prisma as any).execute('period-1', 'admin-1')).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'DISABILITY_POLICY_CONCURRENT_CHANGE' }),
    });
  });

  it('requires the internal administrator role to activate the limit', async () => {
    const tx = { userRole: { findFirst: asyncMock().mockResolvedValue(null) }, $queryRaw: asyncMock(), enrollment: { count: asyncMock() } };
    const prisma = { $transaction: jest.fn(async (callback: (client: any) => Promise<unknown>) => callback(tx)) };
    await expect(new ActivateDisabilityPriorityPolicyUseCase(prisma as any).execute('period-1', 'user-1')).rejects.toThrow(ForbiddenException);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('keeps readiness false while the policy is disabled or NULL rows remain', async () => {
    const prisma = {
      academicPeriod: { findUnique: asyncMock().mockResolvedValue({ id: 'period-1', academicYear: 2027 }) },
      disabilityPriorityPolicy: { findUnique: asyncMock().mockResolvedValue({ enabled: false }) },
      enrollment: { count: asyncMock().mockResolvedValue(1) },
      $queryRaw: asyncMock().mockResolvedValue([{ count: 0 }]),
    };
    await expect(new GetDisabilityPriorityPolicyUseCase(prisma as any).execute('period-1')).resolves.toMatchObject({ enabled: false, unclassifiedCount: 1, overLimitClassrooms: 0, canActivate: false });
  });
});
