import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, jest } from '@jest/globals';
import { RolesGuard } from './roles.guard.js';

describe('RolesGuard', () => {
  it('keeps 403 when the authenticated user lacks the required role', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(['ADMINISTRADOR']),
    } as unknown as Reflector;
    const context = {
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: () => ({ getRequest: () => ({ user: { roles: ['APODERADO'] } }) }),
    } as unknown as ExecutionContext;
    const guard = new RolesGuard(reflector);

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });
});
