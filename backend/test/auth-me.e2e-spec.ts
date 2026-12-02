import { jest } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthController } from '../src/modules/auth/presentation/auth.controller.js';
import { AppModule } from '../src/app.module.js';
import { RolesGuard } from '../src/shared/infrastructure/auth/roles.guard.js';
import { SupabaseAuthGuard } from '../src/shared/infrastructure/auth/supabase-auth.guard.js';
import { PrismaService } from '../src/shared/infrastructure/prisma.service.js';
import { SupabaseAuthService } from '../src/shared/infrastructure/auth/supabase-auth.service.js';

describe('AppModule dependency injection', () => {
  it('starts the real module graph and resolves the auth guard with providers mocked', async () => {
    const internalId = '33333333-3333-4333-8333-333333333333';
    const authSubject = '44444444-4444-4444-8444-444444444444';
    const findUnique = jest.fn<() => Promise<{
      id: string;
      authSubject: string;
      userRoles: { role: { code: string } }[];
    }>>();
    findUnique.mockResolvedValue({
      id: internalId,
      authSubject,
      userRoles: [{ role: { code: 'APODERADO' } }],
    });
    const fakePrisma = {
      userAccount: { findUnique },
    };
    const verifyAccessToken = jest.fn<(token: string) => Promise<{ id: string }>>();
    verifyAccessToken.mockResolvedValue({ id: authSubject });
    const fakeSupabaseAuth = {
      verifyAccessToken,
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(fakePrisma)
      .overrideProvider(SupabaseAuthService)
      .useValue(fakeSupabaseAuth)
      .compile();

    const testApp = moduleRef.createNestApplication();
    try {
      testApp.setGlobalPrefix('api/v1');
      await testApp.init();
      await request(testApp.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer test-token')
        .expect(200)
        .expect({ id: internalId, authSubject, roles: ['APODERADO'] });
    } finally {
      await testApp.close();
    }
  });
});

describe('GET /api/v1/auth/me', () => {
  let app: INestApplication;

  const internalId = '11111111-1111-4111-8111-111111111111';
  const authSubject = '22222222-2222-4222-8222-222222222222';
  const verifyAccessToken = jest.fn<(token: string) => Promise<{ id: string }>>();
  const findUnique = jest.fn<(args: unknown) => Promise<unknown>>();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        SupabaseAuthGuard,
        RolesGuard,
        { provide: Reflector, useValue: new Reflector() },
        { provide: SupabaseAuthService, useValue: { verifyAccessToken } },
        { provide: PrismaService, useValue: { userAccount: { findUnique } } },
      ],
    })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
  });

  beforeEach(() => {
    verifyAccessToken.mockReset();
    findUnique.mockReset();
    verifyAccessToken.mockResolvedValue({ id: authSubject });
  });

  afterAll(async () => app.close());

  it.each(['ADMINISTRADOR', 'APODERADO'])(
    'returns only identity and internal roles for %s',
    async (role) => {
      findUnique.mockResolvedValue({
        id: internalId,
        authSubject,
        userRoles: [{ role: { code: role } }],
      });

      const response = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer test-access-token')
        .expect(200);

      expect(response.body).toEqual({
        id: internalId,
        authSubject,
        roles: [role],
      });
      expect(verifyAccessToken).toHaveBeenCalledWith('test-access-token');
      expect(findUnique).toHaveBeenCalledWith({
        where: { authSubject },
        select: {
          id: true,
          authSubject: true,
          userRoles: {
            select: {
              role: { select: { code: true } },
            },
          },
        },
      });
      expect(Object.keys(response.body).sort()).toEqual(['authSubject', 'id', 'roles']);
    },
  );

  it('keeps the existing 403 behavior when the Supabase user has no UserAccount', async () => {
    findUnique.mockResolvedValue(null);

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer test-access-token')
      .expect(403);

    expect(verifyAccessToken).toHaveBeenCalledWith('test-access-token');
  });

  it('rejects a request without a Bearer token before querying the account', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .expect(401);

    expect(verifyAccessToken).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
  });
});
