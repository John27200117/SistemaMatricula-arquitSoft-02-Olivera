import { supabase } from '../lib/supabase';

const API_URL = (import.meta.env.VITE_API_URL ?? '/api/v1').replace(/\/$/, '');

export type ApiErrorCategory = 'unauthorized' | 'forbidden' | 'conflict' | 'http';
export type ApiAuthMode = 'required' | 'optional' | 'none';

export class ApiError extends Error {
  readonly category: ApiErrorCategory;
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, message: string, body: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
    this.category = status === 401
      ? 'unauthorized'
      : status === 403
        ? 'forbidden'
        : status === 409
          ? 'conflict'
          : 'http';
  }
}

export interface ApiRequestOptions extends Omit<RequestInit, 'headers'> {
  headers?: HeadersInit;
  auth?: ApiAuthMode;
  /** Access token already obtained by the auth context, for identity lookup. */
  accessToken?: string;
  /** Optional metadata hook; does not consume the response body. */
  onResponse?: (response: Response) => void;
}

function responseMessage(body: unknown, fallback: string): string {
  if (typeof body === 'string' && body.trim()) return body;
  if (body && typeof body === 'object' && 'message' in body) {
    const message = body.message;
    if (typeof message === 'string') return message;
    if (Array.isArray(message)) return message.join(', ');
  }
  return fallback;
}

async function parseErrorBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export async function apiFetch<T>(
  endpoint: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const {
    auth = 'optional',
    accessToken: suppliedAccessToken,
    headers: inputHeaders,
    onResponse,
    ...requestOptions
  } = options;
  const headers = new Headers(inputHeaders);

  if (auth !== 'none') {
    let accessToken = suppliedAccessToken;
    if (!accessToken && supabase) {
      const { data, error } = await supabase.auth.getSession();
      if (error && auth === 'required') {
        throw new ApiError(401, 'No hay una sesión autenticada.', { message: error.message });
      }
      accessToken = data.session?.access_token;
    }

    if (auth === 'required' && !accessToken) {
      throw new ApiError(401, 'Inicia sesión para continuar.', { message: 'Missing session' });
    }
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  }

  const bodyIsFormData = typeof FormData !== 'undefined' && requestOptions.body instanceof FormData;
  if (requestOptions.body != null && !bodyIsFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${API_URL}${endpoint}`, {
    ...requestOptions,
    headers,
  });
  onResponse?.(response);

  if (!response.ok) {
    const body = await parseErrorBody(response);
    throw new ApiError(
      response.status,
      responseMessage(body, `Error HTTP ${response.status}`),
      body,
    );
  }

  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
