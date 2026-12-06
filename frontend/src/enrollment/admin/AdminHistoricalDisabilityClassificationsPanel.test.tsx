// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../services/api';
import type { AdminEnrollmentRequestDetail } from '../../services/enrollment-catalog';
import { AdminHistoricalDisabilityClassificationsPanel } from './AdminHistoricalDisabilityClassificationsPanel';

const mocks = vi.hoisted(() => ({
  fetchPending: vi.fn(), fetchPolicy: vi.fn(), fetchDetail: vi.fn(), classify: vi.fn(),
}));
vi.mock('../../services/enrollment-catalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/enrollment-catalog')>()),
  fetchHistoricalDisabilityClassifications: mocks.fetchPending,
  fetchDisabilityPriorityPolicy: mocks.fetchPolicy,
  fetchAdminEnrollmentRequest: mocks.fetchDetail,
  classifyHistoricalDisability: mocks.classify,
}));

const periods = [{ id: 'period-2027', academicYear: 2027 }];
const pending = [{
  id: 'enrollment-legacy', requestId: 'request-legacy', approvedAt: '2026-01-10T10:00:00.000Z',
  request: { requestKind: 'RATIFICATION', createdAt: '2025-12-01T10:00:00.000Z' },
  student: { id: 'student-1', givenNames: 'Lucía', paternalSurname: 'Histórica', maternalSurname: 'Prueba' },
  grade: { displayName: 'Segundo grado' }, vacancy: { section: { displayName: 'B' } },
}];

function detail(): AdminEnrollmentRequestDetail {
  return {
    id: 'request-legacy', requestKind: 'RATIFICATION', studentId: 'student-1', submittedByUserId: 'admin-subject',
    vacancyId: 'vacancy-1', periodId: 'period-2027', requirementSetId: 'set-1', status: 'APROBADA',
    createdAt: '2025-12-01T10:00:00.000Z', updatedAt: '2025-12-02T10:00:00.000Z', student: null,
    applicant: null, documents: [
      {
        id: 'valid-doc', requirementSetId: 'set-1', requirementSetItemId: 'disability-item', evidenceTypeCode: null,
        category: null, version: 1, isCurrentVersion: true, contentType: 'application/pdf', sizeBytes: 633,
        availabilityStatus: 'AVAILABLE', availabilityCheckedAt: '2025-12-02T09:00:00.000Z', confirmedAt: '2025-12-02T09:00:00.000Z',
        uploadedByUserId: 'guardian-1', uploadedAt: '2025-12-02T09:00:00.000Z', reviewStatus: 'PENDING_REVIEW', reviews: [],
        historicalEvidenceReviews: [{ id: 'legacy-review', evidenceTypeCode: 'CONADIS_DISABILITY_CARD', evidenceType: { displayName: 'Carné CONADIS' }, decision: 'APPROVED', justification: 'Alternativa comprobada.', reviewerUserId: 'admin-1', createdAt: '2025-12-03T09:00:00.000Z' }],
      },
      {
        id: 'invalid-doc', requirementSetId: 'set-1', requirementSetItemId: 'disability-item', evidenceTypeCode: null,
        category: null, version: 1, isCurrentVersion: true, contentType: 'application/pdf', sizeBytes: 633,
        availabilityStatus: 'MISSING', availabilityCheckedAt: '2025-12-02T09:00:00.000Z', confirmedAt: '2025-12-02T09:00:00.000Z',
        uploadedByUserId: 'guardian-1', uploadedAt: '2025-12-02T09:00:00.000Z', reviewStatus: 'PENDING_REVIEW', reviews: [],
        historicalEvidenceReviews: [{ id: 'observed-review', evidenceTypeCode: 'IPRESS_DISABILITY_CERTIFICATE', evidenceType: { displayName: 'Certificado IPRESS' }, decision: 'OBSERVED', justification: 'Revisar documento.', reviewerUserId: 'admin-1', createdAt: '2025-12-03T10:00:00.000Z' }],
      },
    ],
    reviews: [], enrollment: { id: 'enrollment-legacy', approvedAt: '2026-01-10T10:00:00.000Z', disabilityPriorityEligible: null },
    vacancy: { id: 'vacancy-1', capacity: 30, occupiedCount: 1, grade: { id: 'grade-1', displayName: 'Segundo grado' }, section: { id: 'section-1', displayName: 'B' } },
    academicPeriod: { id: 'period-2027', academicYear: 2027 },
    requirementSet: { id: 'set-1', enrollmentTypeLabelSnapshot: 'Ratificación', versionNo: 1, status: 'PUBLISHED', items: [{
      id: 'disability-item', code: 'DISABILITY_EVIDENCE', name: 'Evidencia de discapacidad', description: null,
      isRequired: false, displayOrder: 1, hasDocumentRecord: true,
      historicalEvidenceCompatibility: [{ evidenceTypeCode: 'CONADIS_DISABILITY_CARD', evidenceType: { displayName: 'Carné CONADIS' } }],
    }] },
  };
}

function setup() {
  mocks.fetchPending.mockResolvedValue(pending);
  mocks.fetchPolicy.mockResolvedValue({ periodId: 'period-2027', academicYear: 2027, enabled: false, unclassifiedCount: 1, overLimitClassrooms: 0, canActivate: false });
  mocks.fetchDetail.mockResolvedValue(detail());
  return render(<AdminHistoricalDisabilityClassificationsPanel periods={periods} onOpenRequest={vi.fn()} />);
}

describe('AdminHistoricalDisabilityClassificationsPanel', () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it('loads pending classifications, policy and document history; only offers compatible approved evidence', async () => {
    setup();
    expect(await screen.findByText('Lucía Histórica Prueba')).toBeTruthy();
    expect(screen.getByText('Límite deshabilitado')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Lucía Histórica Prueba/ }));
    expect((await screen.findAllByText(/Alternativas autorizadas para el conjunto/)).length).toBe(2);
    fireEvent.click(screen.getByLabelText('Confirmada'));
    const evidenceSelect = screen.getByLabelText('Documento histórico revisado') as HTMLSelectElement;
    expect(Array.from(evidenceSelect.options).map((option) => option.value)).toContain('valid-doc');
    expect(Array.from(evidenceSelect.options).map((option) => option.value)).not.toContain('invalid-doc');
    fireEvent.change(evidenceSelect, { target: { value: 'valid-doc' } });
    fireEvent.change(screen.getByLabelText('Resumen de evidencia revisada'), { target: { value: 'Se verificó el carné en el expediente.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Revisar y clasificar' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    mocks.classify.mockResolvedValue({ enrollmentId: 'enrollment-legacy', disabilityPriorityEligible: true, assessment: { id: 'assessment-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar clasificación' }));
    await waitFor(() => expect(mocks.classify).toHaveBeenCalledWith('enrollment-legacy', {
      result: 'CONFIRMED', evidenceReviewed: 'Se verificó el carné en el expediente.', evidenceDocumentId: 'valid-doc',
    }));
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(screen.getByText(/Clasificación confirmada/)).toBeTruthy();
  });

  it('sends NOT_CONFIRMED without an evidence document and requires confirmation', async () => {
    setup();
    await screen.findByText('Lucía Histórica Prueba');
    fireEvent.click(screen.getByRole('button', { name: /Lucía Histórica Prueba/ }));
    await screen.findByText('Evidencias y revisiones documentales');
    fireEvent.change(screen.getByLabelText('Resumen de evidencia revisada'), { target: { value: 'No se encontró evidencia suficiente.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Revisar y clasificar' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    mocks.classify.mockResolvedValue({ enrollmentId: 'enrollment-legacy', disabilityPriorityEligible: false, assessment: { id: 'assessment-2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar clasificación' }));
    await waitFor(() => expect(mocks.classify).toHaveBeenCalledWith('enrollment-legacy', {
      result: 'NOT_CONFIRMED', evidenceReviewed: 'No se encontró evidencia suficiente.',
    }));
  });

  it('shows empty state, authorization failures and backend conflicts without retrying writes', async () => {
    mocks.fetchPending.mockResolvedValueOnce([]);
    mocks.fetchPolicy.mockResolvedValueOnce({ periodId: 'period-2027', academicYear: 2027, enabled: true, unclassifiedCount: 0, overLimitClassrooms: 0, canActivate: false });
    const { unmount } = render(<AdminHistoricalDisabilityClassificationsPanel periods={periods} onOpenRequest={vi.fn()} />);
    expect(await screen.findByText(/No hay matrículas históricas pendientes/)).toBeTruthy();
    expect(screen.getByText('Límite habilitado')).toBeTruthy();
    unmount();

    mocks.fetchPending.mockRejectedValueOnce(new ApiError(403, 'forbidden', { message: 'forbidden' }));
    mocks.fetchPolicy.mockResolvedValueOnce({ periodId: 'period-2027', academicYear: 2027, enabled: false, unclassifiedCount: 0, overLimitClassrooms: 0, canActivate: false });
    render(<AdminHistoricalDisabilityClassificationsPanel periods={periods} onOpenRequest={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toContain('no tiene permiso');
    expect(mocks.classify).not.toHaveBeenCalled();
  });

  it('shows a domain conflict when the backend rejects invalid evidence', async () => {
    mocks.classify.mockRejectedValue(new ApiError(409, 'invalid evidence', { code: 'HISTORICAL_DISABILITY_EVIDENCE_NOT_APPROVED' }));
    setup();
    await screen.findByText('Lucía Histórica Prueba');
    fireEvent.click(screen.getByRole('button', { name: /Lucía Histórica Prueba/ }));
    await screen.findByText('Evidencias y revisiones documentales');
    fireEvent.click(screen.getByLabelText('Confirmada'));
    fireEvent.change(screen.getByLabelText('Documento histórico revisado'), { target: { value: 'valid-doc' } });
    fireEvent.change(screen.getByLabelText('Resumen de evidencia revisada'), { target: { value: 'Evidencia verificada.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Revisar y clasificar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar clasificación' }));
    expect((await screen.findByRole('alert')).textContent).toContain('La evidencia no cumple');
    expect(mocks.classify).toHaveBeenCalledTimes(1);
  });
});
