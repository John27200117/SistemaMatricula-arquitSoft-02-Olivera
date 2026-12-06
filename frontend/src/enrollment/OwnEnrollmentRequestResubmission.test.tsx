// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../services/api';
import { OwnEnrollmentRequestDetail } from './OwnEnrollmentRequestDetail';
import type { OwnEnrollmentRequest } from '../services/enrollment-catalog';

const mocks = vi.hoisted(() => ({ fetchOwn: vi.fn(), resubmit: vi.fn(), fetchEnrollmentRequestDocuments: vi.fn() }));
vi.mock('../services/enrollment-catalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/enrollment-catalog')>()),
  fetchOwnEnrollmentRequest: mocks.fetchOwn,
  resubmitOwnEnrollmentRequest: mocks.resubmit,
  fetchEnrollmentRequestDocuments: mocks.fetchEnrollmentRequestDocuments,
}));

const observedRequest: OwnEnrollmentRequest = {
  id: 'request-owned', requestKind: 'NEW_STUDENT', studentId: null, status: 'OBSERVADA',
  createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z',
  requirementSetId: 'set-1', requirementSet: { items: [] },
  applicant: { submittedData: {
    givenNames: 'Nombre anterior', paternalSurname: 'Apellido',
    documentType: 'DNI', documentNumber: '00000000', birthDate: '2017-05-10',
    identityDocuments: [{ documentType: 'Pasaporte', documentNumber: 'P-10' }],
    disability: { declared: true, supportingDocumentTypes: ['Constancia declarada'] },
    changeHistory: [{ field: 'givenNames', previousValue: 'Otro' }],
  } },
  reviews: [{ action: 'OBSERVADA', comment: 'Revisar los nombres declarados.', createdAt: '2026-12-01T11:00:00.000Z' }],
};

function renderDetail(request = observedRequest) {
  mocks.fetchOwn.mockResolvedValue(request);
  return render(<OwnEnrollmentRequestDetail requestId="request-owned" onBack={vi.fn()} />);
}

async function openCorrectionForm() {
  await screen.findByText('Detalle de solicitud');
  fireEvent.click(screen.getByRole('button', { name: 'Corregir y subsanar' }));
}

describe('OwnEnrollmentRequestDetail resubmission', () => {
  beforeEach(() => { mocks.fetchEnrollmentRequestDocuments.mockResolvedValue([]); });
  afterEach(() => { cleanup(); mocks.fetchOwn.mockReset(); mocks.resubmit.mockReset(); mocks.fetchEnrollmentRequestDocuments.mockReset(); });

  it('muestra observaciones y precarga los campos admitidos', async () => {
    renderDetail();
    await screen.findByText('Revisar los nombres declarados.');
    fireEvent.click(screen.getByRole('button', { name: 'Corregir y subsanar' }));
    expect((screen.getByLabelText('Nombres') as HTMLInputElement).value).toBe('Nombre anterior');
    expect((screen.getByLabelText('Apellido paterno') as HTMLInputElement).value).toBe('Apellido');
    expect((screen.getByLabelText('Tipo de documento') as HTMLInputElement).value).toBe('Pasaporte');
    expect((screen.getByLabelText('Número de documento') as HTMLInputElement).value).toBe('P-10');
    expect(screen.getByText(/no carga ni verifica archivos/i)).toBeTruthy();
  });

  it('envía solo el campo permitido corregido, actualiza el estado y muestra la acción de subsanación', async () => {
    mocks.resubmit.mockResolvedValue({
      requestId: 'request-owned', previousStatus: 'OBSERVADA', currentStatus: 'PENDIENTE',
      review: { id: 'review-resubmit', action: 'SUBSANADA', comment: 'El apoderado volvió a presentar la solicitud.', createdAt: '2026-12-02T10:00:00.000Z' },
    });
    mocks.fetchOwn.mockResolvedValueOnce(observedRequest).mockResolvedValueOnce({
      ...observedRequest,
      status: 'PENDIENTE',
      reviews: [
        ...observedRequest.reviews,
        { action: 'SUBSANADA', comment: 'El apoderado volvió a presentar la solicitud.', createdAt: '2026-12-02T10:00:00.000Z' },
      ],
      applicant: { submittedData: {
        givenNames: 'Nombre corregido', paternalSurname: 'Apellido',
        changeHistory: [{ field: 'givenNames', previousValue: 'Nombre anterior', previousValuePresent: true, newValue: 'Nombre corregido', newValuePresent: true, changedAt: '2026-12-02T10:00:00.000Z' }],
      } },
    });
    render(<OwnEnrollmentRequestDetail requestId="request-owned" onBack={vi.fn()} />);
    await openCorrectionForm();
    fireEvent.change(screen.getByLabelText('Nombres'), { target: { value: 'Nombre corregido' } });
    fireEvent.click(screen.getByRole('button', { name: 'Revisar cambios' }));
    expect(screen.getByText('Nombre corregido')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y reenviar' }));

    await screen.findByText('Solicitud reenviada: SUBSANADA');
    expect(screen.getByText('Pendiente')).toBeTruthy();
    expect(screen.getByText('Historial de correcciones')).toBeTruthy();
    expect(screen.getByText('Solicitud subsanada')).toBeTruthy();
    expect(screen.getByText('Nombre anterior → Nombre corregido')).toBeTruthy();
    expect(mocks.resubmit).toHaveBeenCalledWith('request-owned', { givenNames: 'Nombre corregido' });
    expect(mocks.fetchOwn).toHaveBeenCalledTimes(2);
  });

  it.each([
    [401, 'Auth expired', 'La sesión venció o no es válida.'],
    [403, 'Forbidden', 'No tienes autorización para subsanar'],
    [409, 'Solo se pueden subsanar solicitudes en estado OBSERVADA.', 'Solo se pueden subsanar'],
    [400, 'Revisa el formulario', 'Revisa el formulario'],
  ])('maneja error HTTP %i durante el reenvío', async (status, apiMessage, expectedMessage) => {
    mocks.resubmit.mockRejectedValue(new ApiError(status, apiMessage, { message: apiMessage }));
    renderDetail();
    await openCorrectionForm();
    fireEvent.click(screen.getByRole('button', { name: 'Revisar cambios' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y reenviar' }));
    expect((await screen.findByRole('alert')).textContent).toContain(expectedMessage);
  });

  it('no habilita subsanación para solicitudes aprobadas o con modalidad sin clasificar', async () => {
    const approved = { ...observedRequest, status: 'APROBADA' };
    renderDetail(approved);
    await screen.findByText('Detalle de solicitud');
    expect(screen.queryByRole('button', { name: 'Corregir y subsanar' })).toBeNull();
    cleanup();
    mocks.fetchOwn.mockReset();
    renderDetail({ ...observedRequest, requestKind: null });
    await screen.findByText('Detalle de solicitud');
    expect(screen.queryByRole('button', { name: 'Corregir y subsanar' })).toBeNull();
  });

  it('permite volver a presentar una ratificación observada sin enviar applicant', async () => {
    mocks.resubmit.mockResolvedValue({
      requestId: 'request-owned', previousStatus: 'OBSERVADA', currentStatus: 'PENDIENTE',
      review: { id: 'review-2', action: 'SUBSANADA', comment: null, createdAt: '2026-12-02T10:00:00.000Z' },
    });
    mocks.fetchOwn.mockResolvedValue({ ...observedRequest, requestKind: 'RATIFICATION', applicant: null });
    render(<OwnEnrollmentRequestDetail requestId="request-owned" onBack={vi.fn()} />);
    await screen.findByRole('button', { name: 'Reenviar ratificación' });
    fireEvent.click(screen.getByRole('button', { name: 'Reenviar ratificación' }));
    await waitFor(() => expect(mocks.resubmit).toHaveBeenCalledWith('request-owned'));
  });
});
