// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../services/api';
import { AdminEnrollmentRequestsPanel } from './AdminEnrollmentRequestsPanel';

const mocks = vi.hoisted(() => ({ fetchAdminEnrollmentRequests: vi.fn() }));
vi.mock('../../services/enrollment-catalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/enrollment-catalog')>()),
  fetchAdminEnrollmentRequests: mocks.fetchAdminEnrollmentRequests,
}));

const sampleRequests = [
  { id: 'request-new-001', requestKind: 'NEW_STUDENT', studentId: null, submittedByUserId: 'user-1', vacancyId: 'vacancy-1', periodId: 'period-1', requirementSetId: 'set-1', status: 'PENDIENTE', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', student: null, applicant: { name: 'Ana Postulante' } },
  { id: 'request-rat-002', requestKind: 'RATIFICATION', studentId: 'student-2', submittedByUserId: 'user-2', vacancyId: 'vacancy-2', periodId: 'period-2', requirementSetId: 'set-2', status: 'OBSERVADA', createdAt: '2026-12-02T10:00:00Z', updatedAt: '2026-12-02T11:00:00Z', student: { givenNames: 'Luis', paternalSurname: 'Estudiante', maternalSurname: null }, applicant: null },
  { id: 'request-transfer-003', requestKind: 'TRANSFER', studentId: null, submittedByUserId: 'user-3', vacancyId: 'vacancy-3', periodId: 'period-3', requirementSetId: 'set-3', status: 'EN_REVISION', createdAt: '2026-12-03T10:00:00Z', updatedAt: '2026-12-03T11:00:00Z', student: null, applicant: { name: 'Marta Traslado' } },
];

describe('AdminEnrollmentRequestsPanel', () => {
  afterEach(() => { cleanup(); mocks.fetchAdminEnrollmentRequests.mockReset(); });

  it('consulta el listado real y muestra los datos disponibles y estados', async () => {
    mocks.fetchAdminEnrollmentRequests.mockResolvedValue(sampleRequests);
    render(<AdminEnrollmentRequestsPanel onViewRequest={vi.fn()} />);
    expect((await screen.findAllByText('Ana Postulante')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Luis Estudiante').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Matrícula nueva').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Ratificación').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Pendiente').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Observada').length).toBeGreaterThan(0);
    expect(screen.getByText(/3 solicitudes recuperadas/)).toBeTruthy();
    expect(screen.getAllByText('period-1').length).toBeGreaterThan(0);
  });

  it('muestra el estado vacío', async () => {
    mocks.fetchAdminEnrollmentRequests.mockResolvedValue([]);
    render(<AdminEnrollmentRequestsPanel onViewRequest={vi.fn()} />);
    expect(await screen.findByText('No hay solicitudes registradas.')).toBeTruthy();
  });

  it('muestra error de API y permite reintentar', async () => {
    mocks.fetchAdminEnrollmentRequests.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(sampleRequests);
    render(<AdminEnrollmentRequestsPanel onViewRequest={vi.fn()} />);
    expect(await screen.findByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect((await screen.findAllByText('Ana Postulante')).length).toBeGreaterThan(0);
    expect(mocks.fetchAdminEnrollmentRequests).toHaveBeenCalledTimes(2);
  });

  it.each([
    [401, 'La sesión venció'],
    [403, 'no tiene permiso'],
  ])('maneja HTTP %s', async (status, message) => {
    mocks.fetchAdminEnrollmentRequests.mockRejectedValue(new ApiError(status, 'failure', { message: 'failure' }));
    render(<AdminEnrollmentRequestsPanel onViewRequest={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toContain(message);
  });

  it('aplica filtros locales por modalidad, estado y nombre o ID', async () => {
    mocks.fetchAdminEnrollmentRequests.mockResolvedValue(sampleRequests);
    render(<AdminEnrollmentRequestsPanel onViewRequest={vi.fn()} />);
    await screen.findAllByText('Ana Postulante');
    fireEvent.change(screen.getByLabelText('Filtrar por modalidad'), { target: { value: 'RATIFICATION' } });
    expect(screen.getAllByText('Luis Estudiante').length).toBeGreaterThan(0);
    expect(screen.queryAllByText('Ana Postulante')).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Filtrar por estado'), { target: { value: 'OBSERVADA' } });
    fireEvent.change(screen.getByLabelText('Buscar por nombre o ID'), { target: { value: 'request-rat' } });
    expect(screen.getAllByText('Luis Estudiante').length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Buscar por nombre o ID'), { target: { value: 'no-existe' } });
    expect(screen.getByText('No hay resultados para estos filtros.')).toBeTruthy();
  });

  it('prepara la navegación al expediente con el ID seleccionado', async () => {
    const onViewRequest = vi.fn();
    mocks.fetchAdminEnrollmentRequests.mockResolvedValue(sampleRequests);
    render(<AdminEnrollmentRequestsPanel onViewRequest={onViewRequest} />);
    await screen.findAllByText('Ana Postulante');
    fireEvent.click(screen.getAllByRole('button', { name: 'Ver expediente' })[0]!);
    await waitFor(() => expect(onViewRequest).toHaveBeenCalledWith('request-new-001'));
  });

  it('identifica y filtra solicitudes de traslado por modalidad', async () => {
    mocks.fetchAdminEnrollmentRequests.mockResolvedValue(sampleRequests);
    render(<AdminEnrollmentRequestsPanel onViewRequest={vi.fn()} />);
    expect((await screen.findAllByText('Traslado')).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Filtrar por modalidad'), { target: { value: 'TRANSFER' } });
    expect(screen.getAllByText('Marta Traslado').length).toBeGreaterThan(0);
    expect(screen.queryAllByText('Ana Postulante')).toHaveLength(0);
  });
});
