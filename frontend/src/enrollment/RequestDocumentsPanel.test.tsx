// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../services/api';
import { RequestDocumentsPanel } from './RequestDocumentsPanel';

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(), createIntent: vi.fn(), upload: vi.fn(), confirm: vi.fn(), download: vi.fn(),
}));
vi.mock('../services/enrollment-catalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/enrollment-catalog')>()),
  fetchEnrollmentRequestDocuments: mocks.fetch,
  createDocumentUploadIntent: mocks.createIntent,
  uploadDocumentToSignedUrl: mocks.upload,
  confirmDocumentUpload: mocks.confirm,
  createDocumentDownloadUrl: mocks.download,
}));

describe('RequestDocumentsPanel', () => {
  beforeEach(() => {
    mocks.fetch.mockResolvedValue([]);
    mocks.createIntent.mockResolvedValue({ uploadIntentId: 'intent-1', uploadUrl: 'https://signed.invalid', expiresAt: '2026-12-02T12:00:00Z' });
    mocks.upload.mockResolvedValue(undefined);
    mocks.confirm.mockResolvedValue({ id: 'doc-1' });
    mocks.download.mockResolvedValue({ downloadUrl: 'https://signed.invalid/opaque', expiresInSeconds: 300 });
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it('shows the associated requirement and available file metadata, then requests download by IDs', async () => {
    mocks.fetch.mockResolvedValue([{
      id: 'doc-1', requirementSetItemId: 'item-1', category: null, version: 1,
      isCurrentVersion: true, contentType: 'application/pdf', sizeBytes: 633,
      availabilityStatus: 'AVAILABLE', availabilityCheckedAt: '2026-12-02T10:00:00Z',
      confirmedAt: '2026-12-02T09:00:00Z', registeredAt: '2026-12-02T09:00:00Z',
      reviewStatus: 'OBSERVED',
      reviews: [{ decision: 'OBSERVED', comment: 'Adjuntar una copia legible.', createdAt: '2026-12-02T10:00:00Z' }],
    }]);

    render(<RequestDocumentsPanel requestId="request-1" requestStatus="PENDIENTE" requirements={[
      { id: 'item-1', name: 'Documento de identidad', isRequired: true },
    ]} />);

    expect(await screen.findByRole('heading', { name: 'Documento de identidad' })).toBeTruthy();
    expect(screen.getByText('Versión 1 · vigente')).toBeTruthy();
    expect(screen.getByText('application/pdf')).toBeTruthy();
    expect(screen.getByText('633 bytes')).toBeTruthy();
    expect(screen.getByText('Disponible')).toBeTruthy();
    expect(screen.getByText('Observado')).toBeTruthy();
    expect(screen.getByText('Adjuntar una copia legible.')).toBeTruthy();
    expect(screen.queryByText(/https:\/\/|storageKey/i)).toBeNull();
    expect(screen.getByRole('button', { name: 'Descargar documento' })).toBeTruthy();
  });

  it.each([
    ['PENDING_REVIEW', 'Pendiente de revisión'],
    ['APPROVED', 'Aprobado'],
    ['OBSERVED', 'Observado'],
  ] as const)('presents review status %s in Spanish', async (reviewStatus, label) => {
    mocks.fetch.mockResolvedValue([{
      id: 'doc-1', requirementSetItemId: null, category: null, version: 2,
      isCurrentVersion: false, contentType: 'image/jpeg', sizeBytes: null,
      availabilityStatus: 'UNKNOWN', availabilityCheckedAt: null,
      confirmedAt: null, registeredAt: '2026-12-02T09:00:00Z', reviewStatus, reviews: [],
    }]);

    render(<RequestDocumentsPanel requestId="request-1" requestStatus="APROBADA" requirements={[]} />);

    expect(await screen.findByText(label)).toBeTruthy();
    expect(screen.getByText('Disponibilidad desconocida')).toBeTruthy();
    expect(screen.getByText('image/jpeg')).toBeTruthy();
    expect(screen.getByText('No informado')).toBeTruthy();
    expect(screen.getByText('Versión 2 · histórica')).toBeTruthy();
  });

  it('shows a query error outside upload controls and does not misreport an empty list', async () => {
    mocks.fetch.mockRejectedValue(new ApiError(503, 'Unavailable', null));
    render(<RequestDocumentsPanel requestId="request-1" requestStatus="APROBADA" requirements={[]} />);

    expect((await screen.findByRole('alert')).textContent).toContain('No se pudo completar la operación documental');
    expect(screen.queryByText('Todavía no hay documentos registrados.')).toBeNull();
    expect(screen.queryByLabelText('Seleccionar archivo')).toBeNull();
  });

  it('shows requirement choices, uploads, confirms and refreshes without sending a client-selected set ID', async () => {
    render(<RequestDocumentsPanel requestId="request-1" requestStatus="PENDIENTE" requirements={[{ id: 'item-1', name: 'DNI', isRequired: true }]} />);
    expect(await screen.findByText('DNI · obligatorio')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Asociar a requisito/), { target: { value: 'item-1' } });
    const file = new File(['%PDF-1.7 sample'], 'id.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Seleccionar archivo'), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Cargar documento' }));
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledWith('request-1', 'intent-1'));
    expect(mocks.createIntent).toHaveBeenCalledWith('request-1', file, { requirementSetItemId: 'item-1' });
    expect(mocks.upload).toHaveBeenCalledWith('https://signed.invalid', file);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });

  it('requires an authorized disability evidence alternative and sends the selected code', async () => {
    render(<RequestDocumentsPanel requestId="request-1" requestStatus="PENDIENTE" requirements={[{
      id: 'disability-item', code: 'DISABILITY_EVIDENCE', name: 'Evidencia de discapacidad', isRequired: false,
      disabilityEvidenceTypes: [{ evidenceTypeCode: 'CONADIS_DISABILITY_CARD', evidenceType: { displayName: 'Carné CONADIS' } }],
    }]} />);
    await screen.findByLabelText(/Asociar a requisito/);
    fireEvent.change(screen.getByLabelText(/Asociar a requisito/), { target: { value: 'disability-item' } });
    const file = new File(['%PDF-1.7 sample'], 'disability.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Seleccionar archivo'), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Cargar documento' }));
    expect(await screen.findByText(/Selecciona una alternativa documental autorizada/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Alternativa documental de discapacidad'), { target: { value: 'CONADIS_DISABILITY_CARD' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cargar documento' }));
    await waitFor(() => expect(mocks.createIntent).toHaveBeenCalledWith('request-1', file, expect.objectContaining({
      requirementSetItemId: 'disability-item', evidenceTypeCode: 'CONADIS_DISABILITY_CARD',
    })));
  });

  it('treats supplementary files as separate from requirements and enforces local size and format hints', async () => {
    render(<RequestDocumentsPanel requestId="request-1" requestStatus="OBSERVADA" requirements={[]} />);
    await screen.findByText('Todavía no hay documentos registrados.');
    const invalid = new File(['bad'], 'script.txt', { type: 'text/plain' });
    fireEvent.change(screen.getByLabelText('Seleccionar archivo'), { target: { files: [invalid] } });
    fireEvent.click(screen.getByRole('button', { name: 'Cargar documento' }));
    expect(await screen.findByText(/PDF, JPG, JPEG o PNG válido/)).toBeTruthy();
    expect(mocks.createIntent).not.toHaveBeenCalled();
  });

  it('rejects files larger than 10 MiB before requesting an upload intent', async () => {
    render(<RequestDocumentsPanel requestId="request-1" requestStatus="PENDIENTE" requirements={[]} />);
    await screen.findByLabelText('Seleccionar archivo');
    const oversized = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Seleccionar archivo'), { target: { files: [oversized] } });
    fireEvent.click(screen.getByRole('button', { name: 'Cargar documento' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/El archivo debe tener un tama/);
    expect(mocks.createIntent).not.toHaveBeenCalled();
  });

  it('does not show upload controls for a finalized request', async () => {
    render(<RequestDocumentsPanel requestId="request-1" requestStatus="APROBADA" requirements={[]} />);
    expect(await screen.findByText('La solicitud no admite nuevas cargas en su estado actual.')).toBeTruthy();
    expect(screen.queryByLabelText('Seleccionar archivo')).toBeNull();
  });
});
