import 'dotenv/config';
import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import {
  AuthError,
  AuthRetryableFetchError,
  createClient,
  type User,
} from '@supabase/supabase-js';

const INVALID_TOKEN_CODES = new Set([
  'bad_jwt',
  'invalid_jwt',
  'invalid_token',
  'session_expired',
  'session_not_found',
  'user_not_found',
  'no_authorization',
]);

function isRejectedToken(error: unknown): boolean {
  if (error instanceof AuthRetryableFetchError) return false;
  if (!(error instanceof AuthError)) return false;

  return error.status === 401 || Boolean(error.code && INVALID_TOKEN_CODES.has(error.code));
}

function createVerificationException(error?: unknown): Error {
  if (error && isRejectedToken(error)) {
    return new UnauthorizedException(
      'El token de autenticación no es válido o ha expirado.',
    );
  }

  // Supabase's retryable fetch error covers network, timeout and retryable
  // upstream failures. Unknown errors also fail closed as service unavailable,
  // without disclosing upstream details to the caller.
  return new ServiceUnavailableException(
    'El servicio de autenticación no está disponible temporalmente.',
  );
}

@Injectable()
export class SupabaseAuthService {
  private readonly supabase;

  constructor() {
    const supabaseUrl = process.env.SUPABASE_URL;
    const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;

    if (!supabaseUrl || !publishableKey) {
      throw new Error(
        'SUPABASE_URL y SUPABASE_PUBLISHABLE_KEY deben estar configuradas.',
      );
    }

    this.supabase = createClient(supabaseUrl, publishableKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    });
  }

  async verifyAccessToken(accessToken: string): Promise<User> {
    let result: Awaited<ReturnType<typeof this.supabase.auth.getUser>>;
    try {
      result = await this.supabase.auth.getUser(accessToken);
    } catch (error) {
      throw createVerificationException(error);
    }

    const { data, error } = result;
    if (error) throw createVerificationException(error);

    if (!data.user) {
      throw new UnauthorizedException(
        'El token de autenticación no es válido o ha expirado.',
      );
    }

    return data.user;
  }
}
