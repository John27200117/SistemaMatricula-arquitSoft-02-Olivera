import { jest } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { EnrollmentModule } from '../src/modules/enrollment/enrollment.module.js';
import { GetEnrollmentRequestByIdUseCase } from '../src/modules/enrollment/application/get-enrollment-request-by-id.use-case.js';
import { PrismaService } from '../src/shared/infrastructure/prisma.service.js';
import { SupabaseAuthGuard } from '../src/shared/infrastructure/auth/supabase-auth.guard.js';

describe('GET /api/v1/enrollment-requests/:id authorization', () => {
  let app: INestApplication;
  const execute = jest.fn();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [EnrollmentModule] })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(GetEnrollmentRequestByIdUseCase)
      .useValue({ execute })
      .overrideGuard(SupabaseAuthGuard)
      .useValue({
        canActivate: (context: { switchToHttp: () => { getRequest: () => { user?: unknown } } }) => {
          context.switchToHttp().getRequest().user = {
            id: '11111111-1111-4111-8111-111111111111', roles: ['APODERADO'],
          };
          return true;
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
  });

  afterAll(async () => app.close());

  it('rejects an APODERADO before querying the administrative detail', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/enrollment-requests/11111111-1111-4111-8111-111111111111')
      .expect(403);
    expect(execute).not.toHaveBeenCalled();
  });
});
