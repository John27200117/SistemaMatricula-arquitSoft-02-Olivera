// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../services/api';
import { AdminEnrollmentRequestDetail } from './AdminEnrollmentRequestDetail';

const mocks = vi.hoisted(() => ({
  fetchAdminEnrollmentRequest: vi.fn(),
  approveAdminEnrollmentRequest: vi.fn(),
  rejectAdminEnrollmentRequest: vi.fn(),
  fetchEnrollmentRequestDocuments: vi.fn(),
}));
vi.mock('../../services/enrollment-catalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/enrollment-catalog')>()),
  fetchAdminEnrollmentRequest: mocks.fetchAdminEnrollmentRequest,
  approveAdminEnrollmentRequest: mocks.approveAdminEnrollmentRequest,
  rejectAdminEnrollmentRequest: mocks.rejectAdminEnrollmentRequest,
  fetchEnrollmentRequestDocuments: mocks.fetchEnrollmentRequestDocuments,
}));

function detail(status: string, overrides: Record<string, unknown> = {}) {
  return {
    id: 'request-decision-1', requestKind: 'NEW_STUDENT', studentId: null,
    submittedByUserId: 'guardian-internal-id', vacancyId: 'vacancy-1', periodId: 'period-1', requirementSetId: 'set-1',
    status, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z',
    student: null,
    applicant: { id: 'applicant-1', submittedData: {
      givenNames: 'Ana', paternalSurname: 'Postulante', documentType: 'DNI', documentNumber: '12345678',
      identityDocuments: [
        { documentType: 'DNI', documentNumber: '12345678' },
        { documentType: 'Carné', documentNumber: 'ABC-123' },
      ],
    }, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z' },
    documents: [], reviews: [], enrollment: null,
    vacancy: { id: 'vacancy-1', capacity: 20, occupiedCount: 4, grade: { id: 'grade-1', displayName: '1.º grado' }, section: { id: 'section-1', displayName: 'A' } },
    academicPeriod: { id: 'period-1', academicYear: 2027 },
    requirementSet: { id: 'set-1', enrollmentTypeLabelSnapshot: 'Matrícula nueva', versionNo: 1, status: 'PUBLISHED' },
    ...overrides,
  };
}

function approveSuccess() {
  return {
    requestId: 'request-decision-1', previousStatus: 'EN_REVISION', currentStatus: 'APROBADA',
    student: { id: 'student-created-1' },
    enrollment: { id: 'enrollment-created-1', approvedAt: '2026-12-03T10:00:00.000Z' },
    vacancy: { id: 'vacancy-1', previousOccupiedCount: 4, currentOccupiedCount: 5, capacity: 20 },
    review: { id: 'review-approved', requestId: 'request-decision-1', actorUserId: 'admin-1', action: 'APROBADA', comment: 'approved', createdAt: '2026-12-03T10:00:00.000Z' },
  };
}

describe('Decisiones administrativas de matrícula', () => {
  beforeEach(() => { mocks.fetchEnrollmentRequestDocuments.mockResolvedValue([]); });
  afterEach(() => {
    cleanup();
    mocks.fetchAdminEnrollmentRequest.mockReset();
    mocks.approveAdminEnrollmentRequest.mockReset();
    mocks.rejectAdminEnrollmentRequest.mockReset();
    mocks.fetchEnrollmentRequestDocuments.mockReset();
  });

  it('aprueba NEW_STUDENT con el documento seleccionado y actualiza el expediente', async () => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValueOnce(detail('EN_REVISION')).mockResolvedValueOnce(detail('APROBADA', {
      studentId: 'student-created-1',
      student: { id: 'student-created-1', givenNames: 'Ana', paternalSurname: 'Postulante', maternalSurname: null, documentType: 'Carné', documentNumber: 'ABC-123', birthDate: null, sex: null, birthPlace: null, department: null, province: null, district: null, address: null },
      applicant: null,
      enrollment: { id: 'enrollment-created-1', approvedAt: '2026-12-03T10:00:00.000Z' },
      reviews: [{ id: 'review-approved', actorUserId: 'admin-1', action: 'APROBADA', comment: 'approved', createdAt: '2026-12-03T10:00:00.000Z' }],
    }));
    mocks.approveAdminEnrollmentRequest.mockResolvedValue(approveSuccess());
    render(<AdminEnrollmentRequestDetail requestId="request-decision-1" onBack={vi.fn()} />);

    const selector = await screen.findByLabelText('Documento definitivo declarado');
    fireEvent.change(selector, { target: { value: JSON.stringify(['CARNÉ', 'ABC-123']) } });
    fireEvent.click(screen.getByRole('button', { name: 'Preparar aprobación' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByText(/postulante Ana Postulante/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y aprobar' }));

    expect((await screen.findByRole('status')).textContent).toContain('Aprobación registrada por el servidor');
    expect(mocks.approveAdminEnrollmentRequest).toHaveBeenCalledWith('request-decision-1', { documentType: 'Carné', documentNumber: 'ABC-123' });
    expect(await screen.findByText('Matrícula registrada')).toBeTruthy();
    expect(screen.getAllByText('student-created-1').length).toBeGreaterThan(0);
    expect(screen.getByText('Solicitud aprobada')).toBeTruthy();
    await waitFor(() => expect(mocks.fetchAdminEnrollmentRequest).toHaveBeenCalledTimes(2));
  });

  it.each([
    ['Falta registrar documentos de requisitos obligatorios.', 'Falta registrar documentos de requisitos obligatorios.'],
    ['STUDENT_DOCUMENT_REQUIRES_REVIEW: Ya existe un estudiante con ese documento.', 'Ya existe un estudiante con ese documento.'],
    ['No existen cupos disponibles para aprobar esta solicitud.', 'No existen cupos disponibles para aprobar esta solicitud.'],
  ])('muestra el rechazo real del backend: %s', async (serverMessage, expectedMessage) => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValue(detail('EN_REVISION'));
    mocks.approveAdminEnrollmentRequest.mockRejectedValue(new ApiError(409, serverMessage, { message: serverMessage }));
    render(<AdminEnrollmentRequestDetail requestId="request-decision-1" onBack={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText('Documento definitivo declarado'), { target: { value: JSON.stringify(['DNI', '12345678']) } });
    fireEvent.click(screen.getByRole('button', { name: 'Preparar aprobación' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar y aprobar' }));
    expect((await screen.findByRole('alert')).textContent).toContain(expectedMessage);
    expect(mocks.fetchAdminEnrollmentRequest).toHaveBeenCalledTimes(1);
  });

  it('no ofrece aprobación si NEW_STUDENT no contiene documento de identidad seleccionable', async () => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValue(detail('EN_REVISION', {
      applicant: { id: 'applicant-1', submittedData: { givenNames: 'Ana' }, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z' },
    }));
    render(<AdminEnrollmentRequestDetail requestId="request-decision-1" onBack={vi.fn()} />);
    const button = await screen.findByRole('button', { name: 'Preparar aprobación' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(mocks.approveAdminEnrollmentRequest).not.toHaveBeenCalled();
  });

  it('rechaza la solicitud con el motivo DTO y actualiza estado e historial', async () => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValueOnce(detail('EN_REVISION')).mockResolvedValueOnce(detail('RECHAZADA', {
      applicant: null,
      reviews: [{ id: 'review-rejected', actorUserId: 'admin-1', action: 'RECHAZADA', comment: 'Motivo registrado para rechazo.', createdAt: '2026-12-03T10:00:00.000Z' }],
    }));
    mocks.rejectAdminEnrollmentRequest.mockResolvedValue({
      requestId: 'request-decision-1', previousStatus: 'EN_REVISION', currentStatus: 'RECHAZADA',
      review: { id: 'review-rejected', requestId: 'request-decision-1', actorUserId: 'admin-1', action: 'RECHAZADA', comment: 'Motivo registrado para rechazo.', createdAt: '2026-12-03T10:00:00.000Z' },
    });
    render(<AdminEnrollmentRequestDetail requestId="request-decision-1" onBack={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText('Motivo del rechazo'), { target: { value: '  Motivo registrado para rechazo.  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preparar rechazo' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y rechazar' }));
    expect((await screen.findByRole('status')).textContent).toContain('RECHAZADA');
    expect(mocks.rejectAdminEnrollmentRequest).toHaveBeenCalledWith('request-decision-1', 'Motivo registrado para rechazo.');
    expect(await screen.findByText('Solicitud rechazada')).toBeTruthy();
    expect(screen.getByText('Motivo registrado para rechazo.')).toBeTruthy();
    await waitFor(() => expect(mocks.fetchAdminEnrollmentRequest).toHaveBeenCalledTimes(2));
  });

  it('valida motivo de rechazo antes de confirmar y enviar', async () => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValue(detail('EN_REVISION'));
    render(<AdminEnrollmentRequestDetail requestId="request-decision-1" onBack={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText('Motivo del rechazo'), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preparar rechazo' }));
    expect((await screen.findByRole('alert')).textContent).toContain('entre 5 y 1000 caracteres');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.rejectAdminEnrollmentRequest).not.toHaveBeenCalled();
  });

  it.each([
    [401, 'sesión venció'], [403, 'no tiene permiso'], [404, 'ya no existe'],
    [409, 'conflicto actual'], [422, 'Motivo inválido'], [500, 'error inesperado'],
  ])('maneja HTTP %s en rechazo sin reintentar escrituras', async (status, expectedMessage) => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValue(detail('EN_REVISION'));
    mocks.rejectAdminEnrollmentRequest.mockRejectedValue(new ApiError(status, status === 409 ? 'conflicto actual' : status === 422 ? 'Motivo inválido' : 'failure', null));
    render(<AdminEnrollmentRequestDetail requestId="request-decision-1" onBack={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText('Motivo del rechazo'), { target: { value: 'Motivo de rechazo válido' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preparar rechazo' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar y rechazar' }));
    expect((await screen.findByRole('alert')).textContent).toContain(expectedMessage);
    expect(mocks.rejectAdminEnrollmentRequest).toHaveBeenCalledTimes(1);
    expect(mocks.fetchAdminEnrollmentRequest).toHaveBeenCalledTimes(1);
  });

  it('previene dobles envíos al aprobar mientras la operación está en curso', async () => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValueOnce(detail('EN_REVISION')).mockResolvedValueOnce(detail('APROBADA', { enrollment: { id: 'enrollment-created-1', approvedAt: '2026-12-03T10:00:00.000Z' } }));
    let resolveApproval: ((value: ReturnType<typeof approveSuccess>) => void) | undefined;
    mocks.approveAdminEnrollmentRequest.mockImplementation(() => new Promise((resolve) => { resolveApproval = resolve; }));
    render(<AdminEnrollmentRequestDetail requestId="request-decision-1" onBack={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText('Documento definitivo declarado'), { target: { value: JSON.stringify(['DNI', '12345678']) } });
    fireEvent.click(screen.getByRole('button', { name: 'Preparar aprobación' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar y aprobar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Procesando…' }));
    expect(mocks.approveAdminEnrollmentRequest).toHaveBeenCalledTimes(1);
    resolveApproval?.(approveSuccess());
    await screen.findByText('Matrícula registrada');
    await waitFor(() => expect(mocks.fetchAdminEnrollmentRequest).toHaveBeenCalledTimes(2));
  });
});
