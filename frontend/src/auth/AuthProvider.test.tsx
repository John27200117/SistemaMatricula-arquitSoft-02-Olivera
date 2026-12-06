// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '@supabase/supabase-js';

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  onAuthStateChange: vi.fn(),
  apiFetch: vi.fn(),
  authListener: undefined as ((event: string, session: Session | null) => void) | undefined,
  unsubscribe: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  supabaseConfigurationError: 'Supabase no está configurado.',
  supabase: {
    auth: {
      getSession: mocks.getSession,
      signInWithPassword: mocks.signInWithPassword,
      signOut: mocks.signOut,
      onAuthStateChange: mocks.onAuthStateChange,
    },
  },
}));

vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/api')>();
  return { ...actual, apiFetch: mocks.apiFetch };
});

import { AuthProvider } from './AuthProvider';
import { useAuth } from './auth-context';

const profile = { id: 'internal-user', authSubject: 'supabase-user', roles: ['APODERADO'] };
const session = {
  access_token: 'test-access-token',
  refresh_token: 'test-refresh-token',
  user: { id: 'supabase-user' },
} as Session;

function Harness() {
  const auth = useAuth();
  return (
    <div>
      <output data-testid="status">{auth.status}</output>
      <output data-testid="roles">{auth.profile?.roles.join(',') ?? ''}</output>
      <output data-testid="error">{auth.error ?? ''}</output>
      <output data-testid="session-present">{auth.session ? 'yes' : 'no'}</output>
      <output data-testid="refresh-present">{auth.session?.refresh_token ? 'yes' : 'no'}</output>
      <button onClick={() => void auth.login('user@example.test', 'test-password').catch(() => undefined)}>login</button>
      <button onClick={() => void auth.logout()}>logout</button>
      <button onClick={() => void auth.retryProfile()}>retry identity</button>
    </div>
  );
}

function renderAuth() {
  return render(<AuthProvider><Harness /></AuthProvider>);
}

describe('AuthProvider', () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authListener = undefined;
    mocks.getSession.mockResolvedValue({ data: { session: null }, error: null });
    mocks.onAuthStateChange.mockImplementation((listener) => {
      mocks.authListener = listener;
      return { data: { subscription: { unsubscribe: mocks.unsubscribe } } };
    });
    mocks.signOut.mockImplementation(async () => {
      mocks.authListener?.('SIGNED_OUT', null);
      return { error: null };
    });
    mocks.apiFetch.mockResolvedValue(profile);
  });

  it('recupera una sesión existente y consulta identidad/rol al backend', async () => {
    mocks.getSession.mockResolvedValue({ data: { session }, error: null });
    renderAuth();

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('authenticated'));
    expect(screen.getByTestId('roles').textContent).toBe('APODERADO');
    expect(mocks.apiFetch).toHaveBeenCalledWith('/auth/me', expect.objectContaining({
      auth: 'required',
      accessToken: 'test-access-token',
    }));
  });

  it.each([
    ['ADMINISTRADOR', { ...profile, roles: ['ADMINISTRADOR'] }],
    ['APODERADO', profile],
  ])('acepta el rol interno %s devuelto por /auth/me', async (_role, returnedProfile) => {
    mocks.signInWithPassword.mockResolvedValue({ data: { session }, error: null });
    mocks.apiFetch.mockResolvedValue(returnedProfile);
    renderAuth();
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('signed-out'));

    fireEvent.click(screen.getByText('login'));
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('authenticated'));
    expect(screen.getByTestId('roles').textContent).toBe(returnedProfile.roles.join(','));
  });

  it('muestra credenciales incorrectas sin crear una sesión interna', async () => {
    mocks.signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: { message: 'Invalid login credentials', code: 'invalid_credentials' },
    });
    renderAuth();
    fireEvent.click(screen.getByText('login'));

    await waitFor(() => expect(screen.getByTestId('error').textContent).toContain('no son correctos'));
    expect(screen.getByTestId('status').textContent).toBe('signed-out');
    expect(mocks.apiFetch).not.toHaveBeenCalled();
  });

  it('trata 403 como cuenta no vinculada y no asigna roles', async () => {
    const { ApiError } = await import('../services/api');
    mocks.getSession.mockResolvedValue({ data: { session }, error: null });
    mocks.apiFetch.mockRejectedValue(new ApiError(403, 'Forbidden', { message: 'Forbidden' }));
    renderAuth();

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('unlinked'));
    expect(screen.getByTestId('roles').textContent).toBe('');
    expect(screen.getByTestId('error').textContent).toContain('aún no está vinculada');
    expect(screen.getByTestId('session-present').textContent).toBe('yes');
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it('cierra sesión al recibir 401 por token vencido o inválido', async () => {
    const { ApiError } = await import('../services/api');
    mocks.getSession.mockResolvedValue({ data: { session }, error: null });
    mocks.apiFetch.mockRejectedValue(new ApiError(401, 'Unauthorized', { message: 'Unauthorized' }));
    renderAuth();

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('signed-out'));
    expect(mocks.signOut).toHaveBeenCalledOnce();
    expect(screen.getByTestId('session-present').textContent).toBe('no');
    expect(screen.getByTestId('error').textContent).toContain('La sesión venció');
  });

  it('conserva la sesión ante 503 y permite reintentar la consulta de identidad', async () => {
    const { ApiError } = await import('../services/api');
    mocks.getSession.mockResolvedValue({ data: { session }, error: null });
    mocks.apiFetch
      .mockRejectedValueOnce(new ApiError(503, 'Unavailable', { message: 'Unavailable' }))
      .mockResolvedValueOnce(profile);
    renderAuth();

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('error'));
    expect(screen.getByTestId('session-present').textContent).toBe('yes');
    expect(screen.getByTestId('refresh-present').textContent).toBe('yes');
    expect(screen.getByTestId('error').textContent).toContain('no está disponible temporalmente');
    expect(mocks.signOut).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('retry identity'));
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('authenticated'));
    expect(mocks.apiFetch).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('session-present').textContent).toBe('yes');
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it('cierra la suscripción de Supabase al desmontar el proveedor', async () => {
    const view = renderAuth();
    await waitFor(() => expect(mocks.onAuthStateChange).toHaveBeenCalledOnce());
    view.unmount();
    expect(mocks.unsubscribe).toHaveBeenCalledOnce();
  });

  it('logout elimina la sesión y el perfil', async () => {
    mocks.getSession.mockResolvedValue({ data: { session }, error: null });
    renderAuth();
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('authenticated'));
    await act(async () => fireEvent.click(screen.getByText('logout')));

    expect(screen.getByTestId('status').textContent).toBe('signed-out');
    expect(screen.getByTestId('roles').textContent).toBe('');
    expect(mocks.signOut).toHaveBeenCalledOnce();
  });
});
