// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../services/api';
import { AdminEnrollmentRequestDetail } from './AdminEnrollmentRequestDetail';

const mocks = vi.hoisted(() => ({ fetchAdminEnrollmentRequest: vi.fn(), fetchEnrollmentRequestDocuments: vi.fn(), approve: vi.fn() }));
vi.mock('../../services/enrollment-catalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/enrollment-catalog')>()),
  fetchAdminEnrollmentRequest: mocks.fetchAdminEnrollmentRequest,
  fetchEnrollmentRequestDocuments: mocks.fetchEnrollmentRequestDocuments,
  approveAdminEnrollmentRequest: mocks.approve,
}));

function makeRequest(overrides: Record<string, unknown> = {}) {
  return {
    id: 'request-001', requestKind: 'NEW_STUDENT', studentId: null, submittedByUserId: 'internal-user-1',
    vacancyId: 'vacancy-1', periodId: 'period-1', requirementSetId: 'set-1', status: 'OBSERVADA',
    createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-02T10:00:00.000Z',
    student: null,
    applicant: {
      id: 'applicant-1',
      submittedData: {
        givenNames: 'Ana', paternalSurname: 'Postulante', documentType: 'DNI', documentNumber: '12345678',
        identityDocuments: [{ documentType: 'DNI', documentNumber: '12345678' }],
        disability: { declared: false, supportingDocumentTypes: [] },
      },
      createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-02T09:00:00.000Z',
    },
    documents: [{
      id: 'document-1', requirementSetId: 'set-1', requirementSetItemId: 'item-1',
      category: 'IDENTIDAD', version: 2, versionSeriesId: 'series-1', supersedesDocumentId: null,
      contentType: 'application/pdf', sizeBytes: 240, availabilityStatus: 'UNKNOWN', availabilityCheckedAt: null,
      confirmedAt: null, uploadedByUserId: null, isCurrentVersion: true, reviewStatus: 'PENDING_REVIEW', reviews: [],
      uploadedAt: '2026-12-01T11:00:00.000Z',
    }],
    reviews: [
      { id: 'review-observed', actorUserId: 'admin-internal-id', action: 'OBSERVADA', comment: 'Revisar los datos declarados.', createdAt: '2026-12-02T09:00:00.000Z' },
      { id: 'review-started', actorUserId: 'admin-internal-id', action: 'REVISION_INICIADA', comment: null, createdAt: '2026-12-02T08:00:00.000Z' },
      { id: 'review-resubmitted', actorUserId: 'guardian-internal-id', action: 'SUBSANADA', comment: 'El apoderado volvió a presentar la solicitud.', createdAt: '2026-12-02T09:30:00.000Z' },
    ],
    enrollment: null,
    vacancy: { id: 'vacancy-1', capacity: 25, occupiedCount: 10, grade: { id: 'grade-1', displayName: '1.º grado' }, section: { id: 'section-1', displayName: 'A' } },
    academicPeriod: { id: 'period-1', academicYear: 2027 },
    requirementSet: {
      id: 'set-1', enrollmentTypeLabelSnapshot: 'Matrícula nueva (demo)', versionNo: 2, status: 'PUBLISHED',
      items: [
        { id: 'item-1', name: 'Documento de identidad', description: 'Identidad del postulante', isRequired: true, displayOrder: 1, hasDocumentRecord: true },
        { id: 'item-2', name: 'Documento complementario', description: null, isRequired: false, displayOrder: 2, hasDocumentRecord: false },
      ],
    },
    ...overrides,
  };
}

describe('AdminEnrollmentRequestDetail', () => {
  beforeEach(() => { mocks.fetchEnrollmentRequestDocuments.mockResolvedValue([]); });
  afterEach(() => { cleanup(); mocks.fetchAdminEnrollmentRequest.mockReset(); mocks.fetchEnrollmentRequestDocuments.mockReset(); mocks.approve.mockReset(); });

  it('carga el detalle NEW_STUDENT y muestra submittedData y resumen', async () => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValue(makeRequest());
    render(<AdminEnrollmentRequestDetail requestId="request-001" onBack={vi.fn()} />);
    expect(await screen.findByText('Resumen de solicitud')).toBeTruthy();
    expect(screen.getByText('Matrícula nueva')).toBeTruthy();
    expect(screen.getAllByText('Ana').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Postulante').length).toBeGreaterThan(0);
    expect(screen.getAllByText('12345678').length).toBeGreaterThan(0);
    expect(screen.getByText(/Periodo académico/).parentElement?.textContent).toContain('2027');
  });

  it('muestra información de ratificación con estudiante definitivo', async () => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValue(makeRequest({
      requestKind: 'RATIFICATION', studentId: 'student-1', applicant: null,
      student: {
        id: 'student-1', givenNames: 'Luis', paternalSurname: 'Estudiante', maternalSurname: 'Antiguo',
        documentType: 'DNI', documentNumber: '87654321', birthDate: null, sex: null, birthPlace: null,
        department: null, province: null, district: null, address: null,
      },
      documents: [], enrollment: { id: 'enrollment-1', approvedAt: '2026-12-02T11:00:00.000Z' },
    }));
    render(<AdminEnrollmentRequestDetail requestId="request-001" onBack={vi.fn()} />);
    expect(await screen.findByText('Ratificación')).toBeTruthy();
    expect(screen.getByText('Luis')).toBeTruthy();
    expect(screen.getByText('Matrícula registrada')).toBeTruthy();
    expect(screen.getByText(/enrollment-1/)).toBeTruthy();
  });

  it('muestra el origen y permite preparar la aprobación de un traslado con el documento definitivo declarado', async () => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValue(makeRequest({
      requestKind: 'TRANSFER', transferOriginInstitution: 'Institución de origen ficticia', status: 'EN_REVISION',
    }));
    mocks.approve.mockResolvedValue({
      requestId: 'request-001', previousStatus: 'EN_REVISION', currentStatus: 'APROBADA',
      enrollment: { id: 'enrollment-transfer', approvedAt: '2026-12-05T10:00:00.000Z' },
      student: { id: 'student-transfer' },
    });
    render(<AdminEnrollmentRequestDetail requestId="request-001" onBack={vi.fn()} />);
    expect(await screen.findByText('Traslado')).toBeTruthy();
    expect(screen.getByText('Institución de origen ficticia')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Documento definitivo declarado'), { target: { value: JSON.stringify(['DNI', '12345678']) } });
    fireEvent.click(screen.getByRole('button', { name: 'Preparar aprobación' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByText(/Vas a aprobar a Ana Postulante/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y aprobar' }));
    await waitFor(() => expect(mocks.approve).toHaveBeenCalledWith('request-001', { documentType: 'DNI', documentNumber: '12345678' }));
  });

  it('muestra requisitos, obligatoriedad y diferencia metadatos de disponibilidad y verificación', async () => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValue(makeRequest());
    render(<AdminEnrollmentRequestDetail requestId="request-001" onBack={vi.fn()} />);
    expect(await screen.findByText('Documentos y requisitos')).toBeTruthy();
    expect(screen.getByText('Requisitos de matrícula')).toBeTruthy();
    expect(screen.getAllByText('Documento de identidad').length).toBeGreaterThan(0);
    expect(screen.getByText('Identidad del postulante')).toBeTruthy();
    expect(screen.getByText('Obligatorio')).toBeTruthy();
    expect(screen.getByText('Opcional')).toBeTruthy();
    expect(screen.getByText('Registro documental asociado')).toBeTruthy();
    expect(screen.getByText('Sin registro documental asociado')).toBeTruthy();
    expect(screen.getByText(/no comprueba que el archivo esté físicamente disponible/i)).toBeTruthy();
    expect(screen.getByText(/ni que haya sido revisado o verificado/i)).toBeTruthy();
    expect(screen.getByText('Registro documental existente')).toBeTruthy();
    expect(screen.getByText('IDENTIDAD')).toBeTruthy();
    expect(screen.getByText(/Disponibilidad desconocida/)).toBeTruthy();
    expect(screen.queryByText('private/path/secret-object-key')).toBeNull();
  });

  it('does not associate a general document with a requirement item when the item link is absent', async () => {
    const request = makeRequest({
      documents: [{ id: 'general-doc', requirementSetId: 'set-1', requirementSetItemId: null, category: null, version: 1, versionSeriesId: 'series-general', supersedesDocumentId: null, contentType: null, sizeBytes: null, availabilityStatus: 'UNKNOWN', availabilityCheckedAt: null, confirmedAt: null, uploadedByUserId: null, isCurrentVersion: true, reviewStatus: 'PENDING_REVIEW', reviews: [], uploadedAt: '2026-12-01T11:00:00.000Z' }],
      requirementSet: {
        ...makeRequest().requirementSet,
        items: [{ id: 'item-1', name: 'Documento de identidad', description: null, isRequired: true, displayOrder: 1, hasDocumentRecord: false }],
      },
    });
    mocks.fetchAdminEnrollmentRequest.mockResolvedValue(request);
    render(<AdminEnrollmentRequestDetail requestId="request-001" onBack={vi.fn()} />);
    expect(await screen.findByText('Sin registro documental asociado')).toBeTruthy();
  });

  it('reports when the response has no requirement set without implying any item status', async () => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValue(makeRequest({ requirementSet: null, requirementSetId: 'missing-set', documents: [] }));
    render(<AdminEnrollmentRequestDetail requestId="request-001" onBack={vi.fn()} />);
    expect(await screen.findByText(/No hay un conjunto de requisitos disponible/)).toBeTruthy();
  });

  it('muestra historial cronológico, actor, comentario y transición relacionada', async () => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValue(makeRequest());
    render(<AdminEnrollmentRequestDetail requestId="request-001" onBack={vi.fn()} />);
    expect(await screen.findByText('Historial administrativo')).toBeTruthy();
    expect(mocks.fetchEnrollmentRequestDocuments).not.toHaveBeenCalled();
    const actions = screen.getAllByRole('heading', { level: 3 })
      .map((heading) => heading.textContent)
      .filter((heading) => ['Revisión iniciada', 'Solicitud observada', 'Solicitud subsanada'].includes(heading ?? ''));
    expect(actions).toEqual(['Revisión iniciada', 'Solicitud observada', 'Solicitud subsanada']);
    expect(screen.getAllByText(/Actor ID: admin-internal-id/).length).toBeGreaterThan(0);
    expect(screen.getByText('Revisar los datos declarados.')).toBeTruthy();
    expect(screen.getByText(/Estado relacionado: Observada.*Pendiente/)).toBeTruthy();
  });

  it('muestra el historial documental separado, reciente primero y con decisión, comentario, fecha y revisor', async () => {
    const request = makeRequest({
      documents: [{
        ...makeRequest().documents[0],
        reviews: [
          { id: 'doc-review-older', reviewerUserId: 'admin-internal-id', decision: 'APPROVED', comment: 'Primera revisión', createdAt: '2026-12-02T10:00:00.000Z' },
          { id: 'doc-review-newer', reviewerUserId: 'admin-internal-id', decision: 'OBSERVED', comment: 'Falta información legible.', createdAt: '2026-12-03T10:00:00.000Z' },
        ],
      }],
    });
    mocks.fetchAdminEnrollmentRequest.mockResolvedValue(request);
    render(<AdminEnrollmentRequestDetail requestId="request-001" onBack={vi.fn()} />);

    expect(await screen.findByText('Historial de revisiones documentales')).toBeTruthy();
    expect(screen.getAllByText('Documento de identidad').length).toBeGreaterThan(0);
    expect(screen.getByText('Primera revisión')).toBeTruthy();
    expect(screen.getByText('Falta información legible.')).toBeTruthy();
    expect(screen.getAllByText(/Identificador del revisor: admin-internal-id/)).toHaveLength(2);
    expect(screen.getAllByText('Aprobado').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Observado').length).toBeGreaterThan(0);
    const text = document.body.textContent ?? '';
    expect(text.indexOf('Falta información legible.')).toBeLessThan(text.indexOf('Primera revisión'));
    const reviewTimes = Array.from(document.querySelectorAll('time[datetime]'))
      .filter((time) => time.closest('li')?.textContent?.includes('Identificador del revisor'));
    expect(reviewTimes.map((time) => time.getAttribute('datetime'))).toEqual([
      '2026-12-03T10:00:00.000Z',
      '2026-12-02T10:00:00.000Z',
    ]);
    expect(mocks.fetchEnrollmentRequestDocuments).not.toHaveBeenCalled();
  });

  it('muestra un mensaje adecuado cuando no existen revisiones documentales', async () => {
    mocks.fetchAdminEnrollmentRequest.mockResolvedValue(makeRequest());
    render(<AdminEnrollmentRequestDetail requestId="request-001" onBack={vi.fn()} />);
    expect(await screen.findByText('Todavía no hay revisiones documentales registradas.')).toBeTruthy();
  });

  it('maneja solicitud inexistente (404), 401, 403 y error 500', async () => {
    const cases = [
      [404, 'no existe o ya no está disponible'],
      [401, 'sesión venció'],
      [403, 'no tiene permiso'],
      [500, 'HTTP 500'],
    ] as const;
    for (const [status, expected] of cases) {
      mocks.fetchAdminEnrollmentRequest.mockRejectedValueOnce(new ApiError(status, 'server error', { message: 'server error' }));
      const { unmount } = render(<AdminEnrollmentRequestDetail requestId="request-001" onBack={vi.fn()} />);
      expect((await screen.findByRole('alert')).textContent).toContain(expected);
      unmount();
    }
  });

  it('muestra el estado de carga y permite volver a la bandeja', async () => {
    let resolveRequest: ((value: ReturnType<typeof makeRequest>) => void) | undefined;
    mocks.fetchAdminEnrollmentRequest.mockImplementation(() => new Promise((resolve) => { resolveRequest = resolve; }));
    const onBack = vi.fn();
    render(<AdminEnrollmentRequestDetail requestId="request-001" onBack={onBack} />);
    expect(screen.getByRole('status').textContent).toContain('Cargando expediente');
    fireEvent.click(screen.getByRole('button', { name: 'Volver a solicitudes' }));
    expect(onBack).toHaveBeenCalledOnce();
    resolveRequest?.(makeRequest());
    await waitFor(() => expect(screen.getByText('Resumen de solicitud')).toBeTruthy());
  });
});
