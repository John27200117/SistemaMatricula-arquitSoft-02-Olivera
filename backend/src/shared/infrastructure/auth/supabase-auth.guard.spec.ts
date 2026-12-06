import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';
import { SupabaseAuthGuard } from './supabase-auth.guard.js';

describe('SupabaseAuthGuard authorization boundaries', () => {
  it('keeps 403 when a valid Supabase user has no internal UserAccount', async () => {
    const service = { verifyAccessToken: jest.fn<(token: string) => Promise<unknown>>().mockResolvedValue({ id: 'auth-subject' }) };
    const prisma = { userAccount: { findUnique: jest.fn<(args: unknown) => Promise<unknown>>().mockResolvedValue(null) } };
    const request = { headers: { authorization: 'Bearer valid-token' } };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    const guard = new SupabaseAuthGuard(service as never, prisma as never);

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.userAccount.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { authSubject: 'auth-subject' },
    }));
  });
});
