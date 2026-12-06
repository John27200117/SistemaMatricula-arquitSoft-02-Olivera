import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/supabase', () => ({ supabase: null }));
const mocks = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  apiFetch: mocks.apiFetch,
}));

import { ApiError } from './api';
import { createDocumentUploadIntent, uploadDocumentToSignedUrl } from './enrollment-catalog';

describe('uploadDocumentToSignedUrl', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends the per-file cache directive and MIME with the signed PUT', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const file = new File(['%PDF-1.7 test'], 'test.pdf', { type: 'application/pdf' });

    await uploadDocumentToSignedUrl('https://signed.invalid/path', file);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://signed.invalid/path');
    expect(init.method).toBe('PUT');
    expect(new Headers(init.headers).get('content-type')).toBe('application/pdf');
    expect(new Headers(init.headers).get('cache-control')).toBe('max-age=0');
    expect(init.body).toBe(file);
  });

  it('surfaces Storage HTTP failures without retrying the signed upload', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('Storage rejected upload', { status: 413 }));
    vi.stubGlobal('fetch', fetchMock);
    const file = new File(['%PDF-1.7 test'], 'test.pdf', { type: 'application/pdf' });

    const upload = uploadDocumentToSignedUrl('https://signed.invalid/path', file);
    await expect(upload).rejects.toBeInstanceOf(ApiError);
    await expect(upload).rejects.toMatchObject({
      status: 413,
      message: 'No se pudo cargar el archivo al almacenamiento.',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('createDocumentUploadIntent', () => {
  afterEach(() => vi.clearAllMocks());

  it('derives the declaration from a 633-byte file and sends the exact File.size', () => {
    const file = new File([new Uint8Array(633)], 'proof.pdf', { type: 'application/pdf' });
    mocks.apiFetch.mockResolvedValue({ uploadIntentId: 'intent', uploadUrl: 'signed', expiresAt: 'later' });

    createDocumentUploadIntent('request-1', file, { requirementSetItemId: 'item-1' });

    const [, options] = mocks.apiFetch.mock.calls[0] as [string, { body: string }];
    expect(JSON.parse(options.body)).toEqual({
      fileExtension: 'pdf', contentType: 'application/pdf', sizeBytes: 633, requirementSetItemId: 'item-1',
    });
  });

  it('rejects a declared MIME that does not match the selected file before requesting an intent', () => {
    const file = new File(['x'], 'proof.pdf', { type: 'image/jpeg' });
    expect(() => createDocumentUploadIntent('request-1', file)).toThrow(ApiError);
    expect(mocks.apiFetch).not.toHaveBeenCalled();
  });

  it('rejects files larger than 10 MiB before requesting an intent', () => {
    const file = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large.pdf', { type: 'application/pdf' });
    expect(() => createDocumentUploadIntent('request-1', file)).toThrow(ApiError);
    expect(mocks.apiFetch).not.toHaveBeenCalled();
  });
});
