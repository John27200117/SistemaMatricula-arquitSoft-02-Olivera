import {
  AuthApiError,
  AuthRetryableFetchError,
  type User,
} from '@supabase/supabase-js';
import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { SupabaseAuthService } from './supabase-auth.service.js';

const validUser = { id: 'supabase-user-id' } as User;
type GetUserMock = jest.Mock<(token: string) => Promise<unknown>>;

function createService(getUser: GetUserMock) {
  process.env.SUPABASE_URL = 'https://auth-project.example.test';
  process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test_key';
  const service = new SupabaseAuthService();
  Object.defineProperty(service, 'supabase', {
    configurable: true,
    value: { auth: { getUser } },
  });
  return service;
}

async function expectHttpError(promise: Promise<unknown>, status: number) {
  try {
    await promise;
    throw new Error('Expected authentication verification to fail');
  } catch (error) {
    expect(error).toHaveProperty('status', status);
    expect(error).toHaveProperty('response.message');
  }
}

describe('SupabaseAuthService.verifyAccessToken', () => {
  const originalUrl = process.env.SUPABASE_URL;
  const originalKey = process.env.SUPABASE_PUBLISHABLE_KEY;

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.SUPABASE_PUBLISHABLE_KEY;
    else process.env.SUPABASE_PUBLISHABLE_KEY = originalKey;
  });

  it('returns the verified Supabase user', async () => {
    const getUser = jest.fn<(token: string) => Promise<unknown>>().mockResolvedValue({ data: { user: validUser }, error: null });
    await expect(createService(getUser).verifyAccessToken('presented-token')).resolves.toBe(validUser);
    expect(getUser).toHaveBeenCalledWith('presented-token');
  });

  it.each([
    ['expired token', new AuthApiError('upstream detail', 401, 'session_expired')],
    ['invalid token', new AuthApiError('upstream detail', 403, 'bad_jwt')],
    ['invalid JWT', new AuthApiError('upstream detail', 400, 'invalid_jwt')],
  ])('classifies %s as 401 without returning upstream details', async (_label, authError) => {
    const getUser = jest.fn<(token: string) => Promise<unknown>>().mockResolvedValue({ data: { user: null }, error: authError });
    const error = await createService(getUser).verifyAccessToken('sensitive-token').catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(UnauthorizedException);
    if (!(error instanceof UnauthorizedException)) throw error;
    expect(error.getStatus()).toBe(401);
    expect(JSON.stringify(error.getResponse())).not.toContain('upstream detail');
    expect(JSON.stringify(error.getResponse())).not.toContain('sensitive-token');
  });

  it.each([
    ['connection failure', 0],
    ['timeout', 504],
    ['remote temporary error', 503],
  ])('classifies Supabase %s as 503', async (_label, status) => {
    const getUser = jest.fn<(token: string) => Promise<unknown>>().mockResolvedValue({
      data: { user: null },
      error: new AuthRetryableFetchError('sensitive upstream detail', status),
    });
    const error = await createService(getUser).verifyAccessToken('sensitive-token').catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    if (!(error instanceof ServiceUnavailableException)) throw error;
    expect(error.getStatus()).toBe(503);
    expect(JSON.stringify(error.getResponse())).not.toContain('sensitive upstream detail');
    expect(JSON.stringify(error.getResponse())).not.toContain('sensitive-token');
  });

  it('classifies thrown network errors and unexpected remote errors as 503', async () => {
    const getUser = jest.fn<(token: string) => Promise<unknown>>().mockRejectedValue(new Error('socket unavailable'));
    await expectHttpError(createService(getUser).verifyAccessToken('token'), 503);
  });

  it('classifies an unexpected Supabase HTTP error as 503 without leaking its message', async () => {
    const getUser = jest.fn<(token: string) => Promise<unknown>>().mockResolvedValue({
      data: { user: null },
      error: new AuthApiError('private upstream detail', 500, 'unexpected_failure'),
    });
    const error = await createService(getUser).verifyAccessToken('token').catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    if (!(error instanceof ServiceUnavailableException)) throw error;
    expect(error.getStatus()).toBe(503);
    expect(JSON.stringify(error.getResponse())).not.toContain('private upstream detail');
  });

  it('classifies an empty successful response as an invalid token', async () => {
    const getUser = jest.fn<(token: string) => Promise<unknown>>().mockResolvedValue({ data: { user: null }, error: null });
    await expectHttpError(createService(getUser).verifyAccessToken('token'), 401);
  });
});
