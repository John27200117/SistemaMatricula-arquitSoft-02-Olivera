import { createContext, useContext } from 'react';
import type { Session } from '@supabase/supabase-js';

export type SupportedRole = 'ADMINISTRADOR' | 'APODERADO';
export type AuthStatus =
  | 'loading'
  | 'signed-out'
  | 'authenticated'
  | 'unlinked'
  | 'configuration-error'
  | 'error';

export interface AuthProfile {
  id: string;
  authSubject: string;
  roles: string[];
}

export interface AuthContextValue {
  status: AuthStatus;
  session: Session | null;
  profile: AuthProfile | null;
  error: string | null;
  login(email: string, password: string): Promise<void>;
  logout(): Promise<void>;
  retryProfile(): Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth debe utilizarse dentro de AuthProvider.');
  return context;
}
