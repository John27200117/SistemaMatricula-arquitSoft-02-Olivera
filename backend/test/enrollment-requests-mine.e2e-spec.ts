import { jest } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { EnrollmentModule } from '../src/modules/enrollment/enrollment.module.js';
import { PrismaService } from '../src/shared/infrastructure/prisma.service.js';
import { SupabaseAuthService } from '../src/shared/infrastructure/auth/supabase-auth.service.js';

describe('GET /api/v1/enrollment-requests/mine', () => {
  let app: INestApplication;
  const authSubject = '11111111-1111-4111-8111-111111111111';
  const internalUserId = '22222222-2222-4222-8222-222222222222';
  let roleCode = 'APODERADO';
  const verifyAccessToken = jest.fn<(token: string) => Promise<{ id: string }>>();
  const findUserAccount = jest.fn<(...args: any[]) => Promise<any>>();
  const findOwnRequests = jest.fn<(...args: any[]) => Promise<any[]>>();

  beforeAll(async () => {
    const prismaMock = {
      userAccount: { findUnique: findUserAccount },
      enrollmentRequest: { findMany: findOwnRequests },
    };
    const moduleRef = await Test.createTestingModule({ imports: [EnrollmentModule] })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideProvider(SupabaseAuthService)
      .useValue({ verifyAccessToken })
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
  });

  beforeEach(() => {
    roleCode = 'APODERADO';
    verifyAccessToken.mockReset().mockResolvedValue({ id: authSubject });
    findUserAccount.mockReset().mockImplementation(async () => ({
      id: internalUserId,
      authSubject,
      userRoles: [{ role: { code: roleCode } }],
    }));
    findOwnRequests.mockReset().mockResolvedValue([]);
  });

  afterAll(async () => app.close());

  it('authenticates, extracts CurrentUser and queries only rows submitted by that internal user', async () => {
    findOwnRequests.mockResolvedValue([{
      id: 'request-1', requestKind: 'NEW_STUDENT',
      status: 'PENDIENTE', createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z', student: null,
      applicant: { submittedData: { givenNames: 'Postulante', paternalSurname: 'de prueba' } },
      academicPeriod: { academicYear: 2027 },
      vacancy: {
        grade: { displayName: '1.º grado', educationLevel: { displayName: 'Primaria' } },
        section: { displayName: 'A' },
      },
    }]);

    await request(app.getHttpServer())
      .get('/api/v1/enrollment-requests/mine')
      .set('Authorization', 'Bearer test-token')
      .expect(200)
      .expect([{ id: 'request-1', requestKind: 'NEW_STUDENT',
        status: 'PENDIENTE', createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z', student: null,
        applicant: { name: 'Postulante de prueba' }, academicYear: 2027,
        educationLevelName: 'Primaria', gradeName: '1.º grado', sectionName: 'A' }]);

    expect(verifyAccessToken).toHaveBeenCalledWith('test-token');
    expect(findOwnRequests).toHaveBeenCalledWith(expect.objectContaining({
      where: { submittedByUserId: internalUserId },
    }));
  });

  it('rejects a different role and does not query requests', async () => {
    roleCode = 'ADMINISTRADOR';
    await request(app.getHttpServer())
      .get('/api/v1/enrollment-requests/mine')
      .set('Authorization', 'Bearer test-token')
      .expect(403);
    expect(findOwnRequests).not.toHaveBeenCalled();
  });

  it('requires a bearer token', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/enrollment-requests/mine')
      .expect(401);
    expect(findOwnRequests).not.toHaveBeenCalled();
  });
});
