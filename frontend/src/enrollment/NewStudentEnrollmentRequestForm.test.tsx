// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../services/api';
import { NewStudentEnrollmentRequestForm } from './NewStudentEnrollmentRequestForm';
import { OwnEnrollmentRequestDetail } from './OwnEnrollmentRequestDetail';
import { emptyApplicantDraft, validateNewStudentRequest, type ApplicantDraft } from './new-student-form-model';

const mocks = vi.hoisted(() => ({ create: vi.fn(), fetchOwn: vi.fn() }));
vi.mock('../services/enrollment-catalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/enrollment-catalog')>()),
  createNewStudentEnrollmentRequest: mocks.create,
  fetchOwnEnrollmentRequest: mocks.fetchOwn,
}));

const typeId = '22222222-2222-4222-8222-222222222222';
const vacancyId = '11111111-1111-4111-8111-111111111111';
const enrollmentTypes = [{ id: typeId, code: 'NUEVO', displayName: 'Matrícula nueva' }];
const vacancies = [{
  id: vacancyId, periodId: '33333333-3333-4333-8333-333333333333', academicYear: 2027,
  educationLevelId: '44444444-4444-4444-8444-444444444444', educationLevelName: 'Primaria',
  gradeId: '55555555-5555-4555-8555-555555555555', gradeName: '1.º grado',
  sectionId: '66666666-6666-4666-8666-666666666666', sectionName: 'A', capacity: 20,
  occupiedCount: 4, availableCount: 16, hasAvailability: true, updatedAt: '2026-12-02T00:00:00.000Z',
}];

function renderForm(onViewRequest = vi.fn()) {
  return render(
    <NewStudentEnrollmentRequestForm
      enrollmentTypes={enrollmentTypes}
      vacancies={vacancies}
      loading={false}
      error={null}
      onViewRequest={onViewRequest}
    />,
  );
}

function chooseTypeAndVacancy() {
  fireEvent.change(screen.getByLabelText('Tipo de matrícula'), { target: { value: typeId } });
  fireEvent.change(screen.getByLabelText('Vacante disponible'), { target: { value: vacancyId } });
}

async function openReview() {
  fireEvent.click(screen.getByRole('button', { name: 'Revisar solicitud' }));
  await screen.findByText('Resumen antes del envío');
}

describe('NewStudentEnrollmentRequestForm', () => {
  beforeEach(() => {
    mocks.create.mockReset();
    mocks.fetchOwn.mockReset();
    vi.stubGlobal('crypto', {
      randomUUID: vi.fn()
        .mockReturnValueOnce('aaaaaaa0-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
        .mockReturnValue('bbbbbbb0-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
    });
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('valida selección obligatoria y formato de fecha sin exigir datos personales', () => {
    const draft: ApplicantDraft = { ...emptyApplicantDraft, birthDate: '2027-02-30' };
    expect(validateNewStudentRequest('', '', draft)).toEqual([
      'Selecciona un tipo de matrícula válido.',
      'Selecciona una vacante válida.',
      'La fecha de nacimiento no es válida.',
    ]);
  });

  it('permite seleccionar tipo y vacante y muestra el resumen académico antes del envío', async () => {
    renderForm();
    chooseTypeAndVacancy();
    fireEvent.change(screen.getByLabelText('Nombres'), { target: { value: 'Nombre de prueba' } });
    await openReview();
    expect(screen.getByText(/Matrícula nueva/)).toBeTruthy();
    expect(screen.getByText(/Primaria · 1.º grado · A · 2027/)).toBeTruthy();
    expect(screen.getByText('Nombre de prueba')).toBeTruthy();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('envía el contrato y la clave de idempotencia, confirma HTTP 201 y permite abrir el detalle', async () => {
    const onViewRequest = vi.fn();
    mocks.create.mockResolvedValue({
      request: { id: 'request-123', requestKind: 'NEW_STUDENT', studentId: null, status: 'PENDIENTE' },
      status: 201,
    });
    renderForm(onViewRequest);
    chooseTypeAndVacancy();
    fireEvent.change(screen.getByLabelText('Nombres'), { target: { value: 'Nombre de prueba' } });
    fireEvent.change(screen.getByLabelText('Tipo de documento principal'), { target: { value: 'DNI' } });
    fireEvent.change(screen.getByLabelText('Número de documento principal'), { target: { value: '12345678' } });
    await openReview();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y enviar' }));

    await screen.findByText('Solicitud registrada correctamente (HTTP 201).');
    expect(mocks.create).toHaveBeenCalledOnce();
    const [payload, key] = mocks.create.mock.calls[0] as [{ vacancyId: string; enrollmentTypeId: string; applicant: Record<string, unknown> }, string];
    expect(payload).toEqual({
      vacancyId,
      enrollmentTypeId: typeId,
      applicant: { givenNames: 'Nombre de prueba', documentType: 'DNI', documentNumber: '12345678' },
    });
    expect(key).toMatch(/^[A-Za-z0-9._~-]{8,128}$/);
    expect(screen.getByText('request-123')).toBeTruthy();
    expect(screen.getByText('PENDIENTE')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalle de la solicitud' }));
    expect(onViewRequest).toHaveBeenCalledWith('request-123');
  });

  it('conserva la clave al reintentar el mismo contenido y genera otra si cambia', async () => {
    mocks.create
      .mockRejectedValueOnce(new ApiError(503, 'Temporal', null))
      .mockRejectedValueOnce(new ApiError(503, 'Temporal', null))
      .mockResolvedValueOnce({ request: { id: 'request-1', status: 'PENDIENTE' }, status: 201 });
    renderForm();
    chooseTypeAndVacancy();
    await openReview();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y enviar' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y enviar' }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
    expect(mocks.create.mock.calls[0]?.[1]).toBe(mocks.create.mock.calls[1]?.[1]);

    fireEvent.click(screen.getByRole('button', { name: 'Volver a editar' }));
    fireEvent.change(screen.getByLabelText('Nombres'), { target: { value: 'Otro nombre' } });
    await openReview();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y enviar' }));
    await screen.findByText('Solicitud registrada correctamente (HTTP 201).');
    expect(mocks.create.mock.calls[2]?.[1]).not.toBe(mocks.create.mock.calls[1]?.[1]);
  });

  it.each([
    [401, 'La sesión venció o no es válida. Inicia sesión nuevamente.'],
    [403, 'Tu cuenta no tiene permiso para registrar esta solicitud.'],
    [409, 'La vacante o la operación entra en conflicto.'],
    [400, 'El cuerpo de la solicitud no es válido.'],
  ])('muestra un mensaje para error HTTP %i', async (status, message) => {
    mocks.create.mockRejectedValue(new ApiError(status, message, { message }));
    renderForm();
    chooseTypeAndVacancy();
    await openReview();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y enviar' }));
    expect((await screen.findByRole('alert')).textContent).toContain(message);
  });

  it('muestra el conflicto específico cuando la clave se reutilizó con otros datos', async () => {
    mocks.create.mockRejectedValue(new ApiError(409, 'Conflict', {
      code: 'IDEMPOTENCY_KEY_REUSED', message: 'Clave reutilizada',
    }));
    renderForm();
    chooseTypeAndVacancy();
    await openReview();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y enviar' }));
    expect((await screen.findByRole('alert')).textContent).toContain('La clave ya se utilizó con otros datos.');
  });

  it('consulta y muestra el detalle propio usando el ID devuelto', async () => {
    mocks.fetchOwn.mockResolvedValue({
      id: 'request-123', requestKind: 'NEW_STUDENT', studentId: null, status: 'PENDIENTE',
      createdAt: '2026-12-02T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z',
      applicant: { submittedData: { givenNames: 'Nombre de prueba' } }, reviews: [],
    });
    render(<OwnEnrollmentRequestDetail requestId="request-123" onBack={vi.fn()} justCreated />);
    expect(await screen.findByText('Pendiente')).toBeTruthy();
    expect(screen.getByText('Nombre de prueba')).toBeTruthy();
    expect(mocks.fetchOwn).toHaveBeenCalledWith('request-123');
  });
});
