import { jest } from '@jest/globals';
import { HttpException, ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { EnrollmentModule } from '../src/modules/enrollment/enrollment.module.js';
import { PrismaService } from '../src/shared/infrastructure/prisma.service.js';
import { RolesGuard } from '../src/shared/infrastructure/auth/roles.guard.js';
import { SupabaseAuthGuard } from '../src/shared/infrastructure/auth/supabase-auth.guard.js';

describe('POST /api/v1/enrollment-requests idempotent business errors', () => {
  let app: INestApplication;
  const userId = '11111111-1111-4111-8111-111111111111';
  const dto = {
    studentId: '22222222-2222-4222-8222-222222222222',
    vacancyId: '33333333-3333-4333-8333-333333333333',
    enrollmentTypeId: '44444444-4444-4444-8444-444444444444',
  };
  let record: any;
  const guardianFind = jest
    .fn<() => Promise<unknown>>()
    .mockRejectedValue(new HttpException('El apoderado no está vinculado al estudiante indicado.', 403));

  beforeAll(async () => {
    const tx = {
      $queryRaw: jest.fn().mockImplementation(async (sql: any) => {
        if (record) return [];
        record = {
          id: 'idempotency-record-id',
          userId: sql.values[0],
          operationScope: sql.values[1],
          key: sql.values[2],
          requestFingerprint: sql.values[3],
          processingStatus: 'PROCESSING',
          responseStatus: null,
          responseBody: null,
        };
        return [{ id: record.id }];
      }),
      idempotencyRecord: {
        findUnique: jest.fn().mockImplementation(async () => record),
        update: jest.fn().mockImplementation(async ({ data }: any) => {
          record = { ...record, ...data };
          return record;
        }),
      },
      guardianStudent: { findUnique: guardianFind },
    };
    const prismaMock = {
      $transaction: jest.fn().mockImplementation(async (callback: any) => callback(tx)),
    };

    const moduleRef = await Test.createTestingModule({ imports: [EnrollmentModule] })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideGuard(SupabaseAuthGuard)
      .useValue({
        canActivate: (context: any) => {
          context.switchToHttp().getRequest().user = { id: userId, roles: ['APODERADO'] };
          return true;
        },
      })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns the same JSON error status, body, and Content-Type on replay', async () => {
    const key = 'request-error-123';
    const first = await request(app.getHttpServer())
      .post('/api/v1/enrollment-requests')
      .set('Idempotency-Key', key)
      .send(dto)
      .expect(403);

    const replay = await request(app.getHttpServer())
      .post('/api/v1/enrollment-requests')
      .set('Idempotency-Key', key)
      .send(dto)
      .expect(403);

    expect(first.body).toEqual({
      statusCode: 403,
      message: 'El apoderado no está vinculado al estudiante indicado.',
    });
    expect(replay.body).toEqual(first.body);
    expect(replay.headers['content-type']).toBe(first.headers['content-type']);
    expect(replay.headers['content-type']).toMatch(/^application\/json/);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(guardianFind).toHaveBeenCalledTimes(1);
  });
});
