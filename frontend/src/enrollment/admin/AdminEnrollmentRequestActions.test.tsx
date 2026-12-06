// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../services/api';
import { AdminEnrollmentRequestDetail } from './AdminEnrollmentRequestDetail';

const mocks = vi.hoisted(() => ({
  fetchAdminEnrollmentRequest: vi.fn(),
  startAdminEnrollmentRequestReview: vi.fn(),
  observeAdminEnrollmentRequest: vi.fn(),
  fetchEnrollmentRequestDocuments: vi.fn(),
}));
vi.mock('../../services/enrollment-catalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/enrollment-catalog')>()),
  fetchAdminEnrollmentRequest: mocks.fetchAdminEnrollmentRequest,
  startAdminEnrollmentRequestReview: mocks.startAdminEnrollmentRequestReview,
  observeAdminEnrollmentRequest: mocks.observeAdminEnrollmentRequest,
  fetchEnrollmentRequestDocuments: mocks.fetchEnrollmentRequestDocuments,
}));

function request(status: string, reviews: unknown[] = []) {
  return {
    id: 'request-1', requestKind: 'NEW_STUDENT', studentId: null, submittedByUserId: 'guardian-1',
    vacancyId: 'vacancy-1', periodId: 'period-1', requirementSetId: 'set-1', status,
    createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z',
    student: null, applicant: { id: 'applicant-1', submittedData: { givenNames: 'Ana' }, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z' },
    documents: [], reviews,
    enrollment: null,
    vacancy: { id: 'vacancy-1', capacity: 20, occupiedCount: 3, grade: { id: 'grade-1', displayName: '1.º grado' }, section: { id: 'section-1', displayName: 'A' } },
    academicPeriod: { id: 'period-1', academicYear: 2027 },
    requirementSet: { id: 'set-1', enrollmentTypeLabelSnapshot: 'Nueva', versionNo: 1, status: 'PUBLISHED' },
  };
}

function review(action: string, comment: string | null = null) {
  return { id: `review-${action}`, requestId: 'request-1', actorUserId: 'admin-1', action, comment, createdAt: '2026-12-02T10:00:00.000Z' };
}

const startResult = { requestId: 'request-1', previousStatus: 'PENDIENTE', currentStatus: 'EN_REVISION', review: review('REVISION_INICIADA') };
const observeResult = { requestId: 'request-1', previousStatus: 'EN_REVISION', currentStatus: 'OBSERVADA', review: review('OBSERVADA', 'Revisar los datos') };

describe('Operaciones administrativas del expediente', () => {
  beforeEach(() => { mocks.fetchEnrollmentRequestDocuments.mockResolvedValue([]); });
  afterEach(() => {
    cleanup();
    mocks.fetchAdminEnrollmentRequest.mockReset();
    mocks.startAdminEnrollmentRequestReview.mockReset();
    mocks.observeAdminEnrollmentRequest.mockReset();
    mocks.fetchEnrollmentRequestDocuments.mockReset();
  });

  it('inicia revisión desde PENDIENTE y refresca el expediente', async () => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValueOnce(request('PENDIENTE')).mockResolvedValueOnce(request('EN_REVISION', [review('REVISION_INICIADA')]));
    mocks.startAdminEnrollmentRequestReview.mockResolvedValue(startResult);
    render(<AdminEnrollmentRequestDetail requestId="request-1" onBack={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Iniciar revisión' }));
    expect((await screen.findByRole('status')).textContent).toMatch(/Revisión iniciada/);
    expect(mocks.startAdminEnrollmentRequestReview).toHaveBeenCalledWith('request-1');
    await waitFor(() => expect(mocks.fetchAdminEnrollmentRequest).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('button', { name: 'Iniciar revisión' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Registrar observación' })).toBeTruthy();
  });

  it('no ofrece iniciar revisión cuando el estado no es PENDIENTE', async () => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValue(request('EN_REVISION'));
    render(<AdminEnrollmentRequestDetail requestId="request-1" onBack={vi.fn()} />);
    await screen.findByRole('heading', { name: 'Registrar observación' });
    expect(screen.queryByRole('button', { name: 'Iniciar revisión' })).toBeNull();
    expect(mocks.startAdminEnrollmentRequestReview).not.toHaveBeenCalled();
  });

  it('confirma una observación, la registra y refresca estado e historial', async () => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValueOnce(request('EN_REVISION')).mockResolvedValueOnce(request('OBSERVADA', [review('OBSERVADA', 'Se requiere corregir la información.') ]));
    mocks.observeAdminEnrollmentRequest.mockResolvedValue(observeResult);
    render(<AdminEnrollmentRequestDetail requestId="request-1" onBack={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText(/Comentario/), { target: { value: '  Se requiere corregir la información.  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Revisar observación' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(mocks.observeAdminEnrollmentRequest).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y registrar' }));
    expect((await screen.findByRole('status')).textContent).toMatch(/Observación registrada/);
    expect(mocks.observeAdminEnrollmentRequest).toHaveBeenCalledWith('request-1', 'Se requiere corregir la información.');
    await waitFor(() => expect(mocks.fetchAdminEnrollmentRequest).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('heading', { name: 'Registrar observación' })).toBeNull();
    expect(screen.getByText('Solicitud observada')).toBeTruthy();
    expect(screen.getByText('Se requiere corregir la información.')).toBeTruthy();
  });

  it('rechaza un comentario inválido antes de abrir confirmación o llamar al backend', async () => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValue(request('EN_REVISION'));
    render(<AdminEnrollmentRequestDetail requestId="request-1" onBack={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText(/Comentario/), { target: { value: '  ab  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Revisar observación' }));
    expect((await screen.findByRole('alert')).textContent).toContain('entre 5 y 1000 caracteres');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.observeAdminEnrollmentRequest).not.toHaveBeenCalled();
  });

  it.each([
    [401, 'sesión venció'],
    [403, 'no tiene permiso'],
    [404, 'ya no existe'],
    [409, 'estado de la solicitud cambió'],
    [422, 'Comentario inválido'],
    [500, 'error inesperado'],
  ])('maneja error HTTP %s al registrar una observación', async (status, expectedMessage) => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValue(request('EN_REVISION'));
    mocks.observeAdminEnrollmentRequest.mockRejectedValue(new ApiError(status, status === 409 ? 'El estado de la solicitud cambió' : status === 422 ? 'Comentario inválido' : 'error', null));
    render(<AdminEnrollmentRequestDetail requestId="request-1" onBack={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText(/Comentario/), { target: { value: 'Comentario suficientemente largo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Revisar observación' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar y registrar' }));
    expect((await screen.findByRole('alert')).textContent).toContain(expectedMessage);
    expect(mocks.fetchAdminEnrollmentRequest).toHaveBeenCalledTimes(1);
  });

  it('impide dobles envíos mientras la observación está en curso', async () => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValueOnce(request('EN_REVISION')).mockResolvedValueOnce(request('OBSERVADA', [review('OBSERVADA')]));
    let resolveObserve: ((value: typeof observeResult) => void) | undefined;
    mocks.observeAdminEnrollmentRequest.mockImplementation(() => new Promise((resolve) => { resolveObserve = resolve; }));
    render(<AdminEnrollmentRequestDetail requestId="request-1" onBack={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText(/Comentario/), { target: { value: 'Comentario válido para observar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Revisar observación' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar y registrar' }));
    const processingButton = await screen.findByRole('button', { name: 'Registrando…' });
    fireEvent.click(processingButton);
    expect(mocks.observeAdminEnrollmentRequest).toHaveBeenCalledTimes(1);
    resolveObserve?.(observeResult);
    await screen.findByRole('status');
    await waitFor(() => expect(mocks.fetchAdminEnrollmentRequest).toHaveBeenCalledTimes(2));
  });
});
