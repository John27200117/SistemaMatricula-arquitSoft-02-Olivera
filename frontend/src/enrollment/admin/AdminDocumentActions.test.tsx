// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminDocumentActions } from './AdminDocumentActions';

const mocks = vi.hoisted(() => ({ createDownload: vi.fn(), review: vi.fn() }));
vi.mock('../../services/enrollment-catalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/enrollment-catalog')>()),
  createDocumentDownloadUrl: mocks.createDownload,
  reviewRequestDocument: mocks.review,
}));

const SIGNED_URL = 'https://signed.invalid/temporary-token';
const objectUrlDescriptor = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
const revokeUrlDescriptor = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');

function mockObjectUrls() {
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:local-preview') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
}

function restoreObjectUrl(name: 'createObjectURL' | 'revokeObjectURL', descriptor: PropertyDescriptor | undefined) {
  if (descriptor) Object.defineProperty(URL, name, descriptor);
  else Reflect.deleteProperty(URL, name);
}

function renderActions(contentType: string | null = 'application/pdf', canReview = true, onUpdated = vi.fn().mockResolvedValue(undefined)) {
  return { ...render(<AdminDocumentActions requestId="request-1" documentId="document-1" contentType={contentType} canReview={canReview} onUpdated={onUpdated} />), onUpdated };
}

describe('AdminDocumentActions', () => {
  beforeEach(() => {
    mocks.createDownload.mockResolvedValue({ downloadUrl: SIGNED_URL, expiresInSeconds: 300 });
    mocks.review.mockResolvedValue({ id: 'review-1' });
    mockObjectUrls();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    restoreObjectUrl('createObjectURL', objectUrlDescriptor);
    restoreObjectUrl('revokeObjectURL', revokeUrlDescriptor);
  });

  it('previews a PDF through a local object URL without displaying the signed URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(['pdf fixture']) });
    vi.stubGlobal('fetch', fetchMock);
    renderActions('application/pdf', false);

    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }));
    const frame = await screen.findByTitle('Vista previa del documento PDF');
    expect(frame.getAttribute('src')).toBe('blob:local-preview');
    expect(mocks.createDownload).toHaveBeenCalledWith('request-1', 'document-1');
    expect(fetchMock).toHaveBeenCalledWith(SIGNED_URL);
    expect(document.body.textContent).not.toContain(SIGNED_URL);
    expect(URL.createObjectURL).toHaveBeenCalledOnce();
  });

  it('previews supported image documents and revokes the local URL when closed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(['image fixture']) }));
    renderActions('image/png', false);
    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }));
    expect(await screen.findByAltText('Vista previa del documento')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar vista previa' }));
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:local-preview'));
  });

  it('keeps download available for an unsupported content type without attempting preview', () => {
    renderActions('application/octet-stream', false);
    expect(screen.getByText(/no admite vista previa/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Descargar documento' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Vista previa' })).toBeNull();
    expect(mocks.createDownload).not.toHaveBeenCalled();
  });

  it('reports preview errors and leaves the download action available', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, blob: async () => new Blob() }));
    renderActions('application/pdf', false);
    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Puedes descargar/);
    expect(screen.getByRole('button', { name: 'Descargar documento' })).toBeTruthy();
  });

  it('requires a unique selected decision and explicit confirmation before submitting', async () => {
    const { onUpdated } = renderActions();
    const approve = screen.getByLabelText('Aprobar documento') as HTMLInputElement;
    const observe = screen.getByLabelText('Observar documento') as HTMLInputElement;
    expect((screen.getByRole('button', { name: 'Continuar con revisión' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(approve);
    fireEvent.click(observe);
    expect(approve.checked).toBe(false);
    expect(observe.checked).toBe(true);
    expect(mocks.review).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Continuar con revisión' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar decisión' }));
    await waitFor(() => expect(mocks.review).toHaveBeenCalledWith('request-1', 'document-1', { decision: 'OBSERVED' }));
    expect(onUpdated).toHaveBeenCalledOnce();
  });

  it('blocks duplicate review submissions while the first request is pending', async () => {
    let resolveReview!: (value: { id: string }) => void;
    mocks.review.mockImplementation(() => new Promise((resolve) => { resolveReview = resolve; }));
    renderActions();
    fireEvent.click(screen.getByLabelText('Aprobar documento'));
    fireEvent.click(screen.getByRole('button', { name: 'Continuar con revisión' }));
    const confirm = screen.getByRole('button', { name: 'Confirmar decisión' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(mocks.review).toHaveBeenCalledOnce();
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    resolveReview({ id: 'review-1' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Confirmar aprobación/ })).toBeNull());
  });
});
