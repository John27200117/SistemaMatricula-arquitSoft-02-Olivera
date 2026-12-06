import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session } from '@supabase/supabase-js';
import { apiFetch, ApiError } from '../services/api';
import { supabase, supabaseConfigurationError } from '../lib/supabase';
import { AuthContext, type AuthContextValue, type AuthProfile, type AuthStatus } from './auth-context';

function identityErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return 'No se pudo consultar la identidad en el sistema. Comprueba tu conexión e inténtalo de nuevo.';
  }

  if (error.status === 403) {
    return 'Tu cuenta inició sesión, pero aún no está vinculada o habilitada en el sistema. Contacta al administrador de la institución.';
  }

  if (error.status === 401) {
    return 'La sesión venció o el token no es válido. Inicia sesión nuevamente.';
  }

  if (error.status === 503) {
    return 'El servicio de autenticación no está disponible temporalmente. Tu sesión se conserva; inténtalo nuevamente.';
  }

  return error.message || 'No se pudo consultar tu identidad en el sistema.';
}

function loginErrorMessage(error: { message: string; code?: string }): string {
  if (error.code === 'invalid_credentials' || /invalid login credentials/i.test(error.message)) {
    return 'El correo o la contraseña no son correctos.';
  }

  return 'No se pudo iniciar sesión. Verifica tus datos e inténtalo nuevamente.';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(supabase ? 'loading' : 'configuration-error');
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  const [error, setError] = useState<string | null>(supabaseConfigurationError);
  const generation = useRef(0);
  const pendingSessionError = useRef<string | null>(null);
  const profileRequest = useRef<{
    accessToken: string;
    promise: Promise<AuthProfile>;
  } | null>(null);

  const loadProfile = useCallback((accessToken: string): Promise<AuthProfile> => {
    if (profileRequest.current?.accessToken === accessToken) {
      return profileRequest.current.promise;
    }

    const promise = apiFetch<AuthProfile>('/auth/me', {
      method: 'GET',
      auth: 'required',
      accessToken,
    });
    profileRequest.current = { accessToken, promise };
    void promise.catch(() => {
      if (profileRequest.current?.promise === promise) profileRequest.current = null;
    });
    return promise;
  }, []);

  const applySession = useCallback((nextSession: Session | null) => {
    const currentGeneration = ++generation.current;
    setSession(nextSession);
    setProfile(null);
    setError(null);

    if (!nextSession) {
      setStatus('signed-out');
      setError(pendingSessionError.current);
      pendingSessionError.current = null;
      return;
    }

    setStatus('loading');
    void loadProfile(nextSession.access_token)
      .then((nextProfile) => {
        if (generation.current !== currentGeneration) return;
        setProfile(nextProfile);
        setStatus('authenticated');
      })
      .catch(async (profileError: unknown) => {
        if (generation.current !== currentGeneration) return;

        if (profileError instanceof ApiError && profileError.status === 403) {
          setStatus('unlinked');
          setError(identityErrorMessage(profileError));
          return;
        }

        if (profileError instanceof ApiError && profileError.status === 401) {
          pendingSessionError.current = identityErrorMessage(profileError);
          await supabase?.auth.signOut();
          if (generation.current === currentGeneration) {
            setSession(null);
            setProfile(null);
            setStatus('signed-out');
            setError(pendingSessionError.current);
            pendingSessionError.current = null;
          }
          return;
        }

        setStatus('error');
        setError(identityErrorMessage(profileError));
      });
  }, [loadProfile]);

  useEffect(() => {
    if (!supabase) return;

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      applySession(nextSession);
    });

    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) {
        setStatus('error');
        setError('No se pudo recuperar la sesión. Vuelve a iniciar sesión.');
        return;
      }
      applySession(data.session);
    });

    return () => {
      generation.current += 1;
      subscription.unsubscribe();
    };
  }, [applySession]);

  const login = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error(supabaseConfigurationError ?? 'Supabase no está configurado.');

    setStatus('loading');
    setError(null);
    pendingSessionError.current = null;
    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (signInError) {
      setStatus('signed-out');
      const message = loginErrorMessage(signInError);
      setError(message);
      throw new Error(message);
    }

    applySession(data.session);
  }, [applySession]);

  const logout = useCallback(async () => {
    if (!supabase) return;
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) throw new Error('No se pudo cerrar la sesión. Inténtalo nuevamente.');
    applySession(null);
  }, [applySession]);

  const retryProfile = useCallback(async () => {
    if (!session) return;
    profileRequest.current = null;
    applySession(session);
  }, [applySession, session]);

  const value = useMemo<AuthContextValue>(() => ({
    status,
    session,
    profile,
    error,
    login,
    logout,
    retryProfile,
  }), [status, session, profile, error, login, logout, retryProfile]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

