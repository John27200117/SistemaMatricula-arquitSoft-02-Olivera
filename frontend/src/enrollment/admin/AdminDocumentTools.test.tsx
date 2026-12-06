// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminDocumentTools } from './AdminDocumentTools';

const mocks = vi.hoisted(() => ({ review: vi.fn(), historicalReview: vi.fn() }));
vi.mock('../../services/enrollment-catalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/enrollment-catalog')>()),
  reviewRequestDocument: mocks.review,
  reviewHistoricalDocumentEvidence: mocks.historicalReview,
}));

const documentFixture = {
  id: 'doc-1', requirementSetId: 'set-1', requirementSetItemId: 'item-1', category: null,
  version: 1, isCurrentVersion: true, contentType: 'application/pdf', sizeBytes: 10,
  availabilityStatus: 'AVAILABLE' as const, availabilityCheckedAt: '2026-12-02T12:00:00Z',
  confirmedAt: '2026-12-02T12:00:00Z', uploadedByUserId: 'guardian-1', uploadedAt: '2026-12-02T12:00:00Z',
  reviewStatus: 'PENDING_REVIEW' as const, reviews: [],
};

describe('AdminDocumentTools', () => {
  beforeEach(() => { mocks.review.mockResolvedValue({ id: 'review-1' }); mocks.historicalReview.mockResolvedValue({ id: 'historical-review-1' }); });
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it('requires one explicit decision and confirmation before reviewing, then refreshes the expediente', async () => {
    const onUpdated = vi.fn().mockResolvedValue(undefined);
    render(<AdminDocumentTools requestId="request-1" requestStatus="EN_REVISION" documents={[documentFixture]} onUpdated={onUpdated} />);
    const approve = screen.getByLabelText('Aprobar documento') as HTMLInputElement;
    const observe = screen.getByLabelText('Observar documento') as HTMLInputElement;
    fireEvent.click(approve);
    fireEvent.click(observe);
    expect(approve.checked).toBe(false);
    expect(observe.checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Continuar con revisión' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar decisión' }));
    await waitFor(() => expect(onUpdated).toHaveBeenCalledOnce());
  });

  it('keeps unknown historical documents visible without offering a review action', () => {
    const historical = { ...documentFixture, id: 'legacy', contentType: null, availabilityStatus: 'UNKNOWN' as const, availabilityCheckedAt: null };
    render(<AdminDocumentTools requestId="request-1" requestStatus="PENDIENTE" documents={[historical]} onUpdated={vi.fn()} />);
    expect(screen.getByText(/disponibilidad desconocida/)).toBeTruthy();
    expect(screen.queryByLabelText('Aprobar documento')).toBeNull();
    expect(document.body.textContent).not.toContain('storageKey');
  });

  it('requires and sends the alternative verified by the administrator for disability evidence', async () => {
    const onUpdated = vi.fn().mockResolvedValue(undefined);
    const disabilityDoc = { ...documentFixture, evidenceTypeCode: 'IPRESS_DISABILITY_CERTIFICATE' as const };
    render(<AdminDocumentTools requestId="request-1" requestStatus="EN_REVISION" documents={[disabilityDoc]} requirements={[{
      id: 'item-1', code: 'DISABILITY_EVIDENCE', name: 'Evidencia de discapacidad', description: null, isRequired: false, displayOrder: 1, hasDocumentRecord: true,
      disabilityEvidenceTypes: [{ evidenceTypeCode: 'IPRESS_DISABILITY_CERTIFICATE' as const, evidenceType: { displayName: 'Certificado IPRESS' } }],
    }]} onUpdated={onUpdated} />);
    fireEvent.click(screen.getByLabelText('Aprobar documento'));
    fireEvent.change(screen.getByLabelText('Alternativa verificada por administración'), { target: { value: 'IPRESS_DISABILITY_CERTIFICATE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar con revisión' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar decisión' }));
    await waitFor(() => expect(mocks.review).toHaveBeenCalledWith('request-1', 'doc-1', expect.objectContaining({
      decision: 'APPROVED', verifiedEvidenceTypeCode: 'IPRESS_DISABILITY_CERTIFICATE',
    })));
  });

  it('records historical evidence compatibility without claiming it classifies the enrollment', async () => {
    const onUpdated = vi.fn().mockResolvedValue(undefined);
    const historical = { ...documentFixture, id: 'legacy-doc', evidenceTypeCode: null as null };
    render(<AdminDocumentTools requestId="request-1" requestStatus="APROBADA" documents={[historical]} historicalClassificationPending requirements={[{
      id: 'item-1', code: 'DISABILITY_EVIDENCE', name: 'Evidencia de discapacidad', description: null, isRequired: false, displayOrder: 1, hasDocumentRecord: true,
      historicalEvidenceCompatibility: [{ evidenceTypeCode: 'CONADIS_DISABILITY_CARD' as const, evidenceType: { displayName: 'Carné CONADIS' } }],
    }]} onUpdated={onUpdated} />);
    expect(screen.getByText(/no clasifica la matrícula/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Alternativa histórica comprobada'), { target: { value: 'CONADIS_DISABILITY_CARD' } });
    fireEvent.click(screen.getByLabelText('Aprobada'));
    fireEvent.change(screen.getByLabelText('Justificación'), { target: { value: 'Carné comprobado en el expediente.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar revisión histórica' }));
    await waitFor(() => expect(mocks.historicalReview).toHaveBeenCalledWith('request-1', 'legacy-doc', {
      decision: 'APPROVED', evidenceTypeCode: 'CONADIS_DISABILITY_CARD', justification: 'Carné comprobado en el expediente.',
    }));
    expect(onUpdated).toHaveBeenCalledOnce();
  });
});
