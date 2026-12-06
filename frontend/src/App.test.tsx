// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from './auth/auth-context';

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn(), fetchVacancies: vi.fn(), fetchEnrollmentTypes: vi.fn() }));
vi.mock('./services/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('./services/api')>()), apiFetch: mocks.apiFetch }));
vi.mock('./services/enrollment-catalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./services/enrollment-catalog')>()),
  fetchVacancies: mocks.fetchVacancies,
  fetchEnrollmentTypes: mocks.fetchEnrollmentTypes,
}));

import App from './App';

function renderAs(role: 'ADMINISTRADOR' | 'APODERADO') {
  const value: AuthContextValue = {
    status: 'authenticated',
    session: { user: { email: 'test@example.invalid' } } as unknown as AuthContextValue['session'],
    profile: { id: 'internal-user', authSubject: 'auth-subject', roles: [role] },
    error: null,
    login: vi.fn(async () => undefined), logout: vi.fn(async () => undefined), retryProfile: vi.fn(async () => undefined),
  };
  return render(<AuthContext.Provider value={value}><App /></AuthContext.Provider>);
}

describe('admin-only navigation for historical classification', () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  beforeEach(() => {
    mocks.apiFetch.mockResolvedValue({ academicPeriods: [{ id: 'period-2027', academicYear: 2027 }], educationLevels: [] });
    mocks.fetchVacancies.mockResolvedValue([]);
    mocks.fetchEnrollmentTypes.mockResolvedValue([]);
  });

  it('shows the historical classification section only to administrators', async () => {
    const { unmount } = renderAs('ADMINISTRADOR');
    expect(await screen.findByRole('button', { name: /Clasificación histórica/ })).toBeTruthy();
    unmount();
    renderAs('APODERADO');
    expect((await screen.findAllByRole('button', { name: /Mis solicitudes/ })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Clasificación histórica/ })).toBeNull();
  });
});
