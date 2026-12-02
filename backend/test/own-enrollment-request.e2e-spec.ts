import { jest } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { EnrollmentModule } from '../src/modules/enrollment/enrollment.module.js';
import { GetOwnEnrollmentRequestUseCase } from '../src/modules/enrollment/application/get-own-enrollment-request.use-case.js';
import { PrismaService } from '../src/shared/infrastructure/prisma.service.js';
import { SupabaseAuthGuard } from '../src/shared/infrastructure/auth/supabase-auth.guard.js';

describe('GET /api/v1/enrollment-requests/:id/mine', () => {
  let app: INestApplication;
  let roles = ['APODERADO'];
  const guardianId = '11111111-1111-4111-8111-111111111111';
  const execute = jest.fn<(...args: any[]) => Promise<unknown>>();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [EnrollmentModule] })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(GetOwnEnrollmentRequestUseCase)
      .useValue({ execute })
      .overrideGuard(SupabaseAuthGuard)
      .useValue({
        canActivate: (context: { switchToHttp: () => { getRequest: () => { user?: unknown } } }) => {
          context.switchToHttp().getRequest().user = { id: guardianId, roles };
          return true;
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
  });

  afterAll(async () => app.close());

  it('allows APODERADO and passes the authenticated account id to the owner-scoped query', async () => {
    roles = ['APODERADO'];
    execute.mockResolvedValue({ id: 'request-id', reviews: [{ comment: 'Corregir' }] });
    await request(app.getHttpServer())
      .get('/api/v1/enrollment-requests/request-id/mine')
      .expect(200);
    expect(execute).toHaveBeenCalledWith('request-id', guardianId);
  });

  it('rejects an ADMINISTRADOR from the apoderado-only route', async () => {
    roles = ['ADMINISTRADOR'];
    execute.mockClear();
    await request(app.getHttpServer())
      .get('/api/v1/enrollment-requests/request-id/mine')
      .expect(403);
    expect(execute).not.toHaveBeenCalled();
  });
});
