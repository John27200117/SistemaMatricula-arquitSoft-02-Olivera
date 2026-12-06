// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../services/api';
import { OwnEnrollmentRequestsPanel } from './OwnEnrollmentRequestsPanel';

const mocks = vi.hoisted(() => ({ fetchOwnEnrollmentRequests: vi.fn() }));
vi.mock('../services/enrollment-catalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/enrollment-catalog')>()),
  fetchOwnEnrollmentRequests: mocks.fetchOwnEnrollmentRequests,
}));

const requests = [
  'PENDIENTE', 'EN_REVISION', 'OBSERVADA', 'APROBADA', 'RECHAZADA',
].map((status, index) => ({
  id: `request-${index}`, requestKind: 'NEW_STUDENT', status,
  createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z',
  student: null, applicant: { name: `Postulante ${index}` }, academicYear: 2027,
  educationLevelName: 'Primaria', gradeName: '1.º grado', sectionName: 'A',
}));

describe('OwnEnrollmentRequestsPanel', () => {
  afterEach(() => { cleanup(); mocks.fetchOwnEnrollmentRequests.mockReset(); });

  it('muestra el estado vacío y permite iniciar una nueva solicitud', async () => {
    const onCreateNew = vi.fn();
    mocks.fetchOwnEnrollmentRequests.mockResolvedValue([]);
    render(<OwnEnrollmentRequestsPanel onViewRequest={vi.fn()} onCreateNew={onCreateNew} />);
    expect(await screen.findByText('Todavía no tienes solicitudes.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar matrícula nueva' }));
    expect(onCreateNew).toHaveBeenCalledOnce();
  });

  it('muestra los estados de matrícula y abre detalle por ID', async () => {
    const onViewRequest = vi.fn();
    mocks.fetchOwnEnrollmentRequests.mockResolvedValue(requests);
    render(<OwnEnrollmentRequestsPanel onViewRequest={onViewRequest} onCreateNew={vi.fn()} />);
    await screen.findByText('Postulante 0');
    for (const label of ['Pendiente', 'En revisión', 'Observada', 'Aprobada', 'Rechazada']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    const detailsButtons = screen.getAllByRole('button', { name: 'Consultar detalle' });
    fireEvent.click(detailsButtons[2]!);
    expect(onViewRequest).toHaveBeenCalledWith('request-2');
  });

  it('muestra errores de autorización y permite reintentar', async () => {
    mocks.fetchOwnEnrollmentRequests
      .mockRejectedValueOnce(new ApiError(403, 'Forbidden', null))
      .mockResolvedValueOnce([]);
    render(<OwnEnrollmentRequestsPanel onViewRequest={vi.fn()} onCreateNew={vi.fn()} />);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Tu cuenta no tiene permiso');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.getByText('Todavía no tienes solicitudes.')).toBeTruthy());
  });
});
