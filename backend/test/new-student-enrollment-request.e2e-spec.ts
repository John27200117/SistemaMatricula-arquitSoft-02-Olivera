import { jest } from '@jest/globals';
import { ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { EnrollmentModule } from '../src/modules/enrollment/enrollment.module.js';
import { PrismaService } from '../src/shared/infrastructure/prisma.service.js';
import { SupabaseAuthGuard } from '../src/shared/infrastructure/auth/supabase-auth.guard.js';
import { CreateNewStudentEnrollmentRequestUseCase } from '../src/modules/enrollment/application/create-new-student-enrollment-request.use-case.js';

describe('POST /api/v1/enrollment-requests/new-student authorization', () => {
  let app: INestApplication;
  const useCaseExecute = jest.fn();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [EnrollmentModule] })
      .overrideProvider(PrismaService)
      .useValue({ $transaction: jest.fn() })
      .overrideGuard(SupabaseAuthGuard)
      .useValue({
        canActivate: (context: { switchToHttp: () => { getRequest: () => { user?: unknown } } }) => {
          context.switchToHttp().getRequest().user = {
            id: '11111111-1111-4111-8111-111111111111', roles: ['ADMINISTRADOR'],
          };
          return true;
        },
      })
      .overrideProvider(CreateNewStudentEnrollmentRequestUseCase)
      .useValue({ execute: useCaseExecute })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });

  afterAll(async () => app.close());

  it('rejects a non-APODERADO role before invoking the use case', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/enrollment-requests/new-student')
      .set('Idempotency-Key', 'new-student-123')
      .send({
        vacancyId: '33333333-3333-4333-8333-333333333333',
        enrollmentTypeId: '44444444-4444-4444-8444-444444444444',
        applicant: {},
      })
      .expect(403);

    expect(useCaseExecute).not.toHaveBeenCalled();
  });
});
