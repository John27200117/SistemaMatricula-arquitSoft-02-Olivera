import { ServiceUnavailableException } from '@nestjs/common';
import { jest } from '@jest/globals';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createStorageApiKeyFetch, isMissingStorageObject, isSecureDocumentBucket, SupabaseDocumentStorageAdapter } from './supabase-document-storage.adapter.js';

const secureBucketConfig = {
  public: false,
  file_size_limit: 10 * 1024 * 1024,
  allowed_mime_types: ['application/pdf', 'image/jpeg', 'image/png'],
};
type StorageResult<T> = { data: T; error: null } | { data: null; error: { message: string } };

describe('isMissingStorageObject', () => {
  it.each([
    ['HTTP 404', { statusCode: '404' }],
    ['numeric HTTP 404', { statusCode: 404 }],
    ['NoSuchKey code', { error: 'NoSuchKey' }],
    ['NoSuchKey name', { name: 'NoSuchKey' }],
  ])('treats %s as expected absence', (_label, error) => {
    expect(isMissingStorageObject(error)).toBe(true);
  });

  it.each([
    ['unauthorized', { statusCode: '401', error: 'Unauthorized' }],
    ['forbidden', { statusCode: '403', error: 'AccessDenied' }],
    ['server failure', { statusCode: '500', error: 'InternalError' }],
  ])('does not treat %s as absence', (_label, error) => {
    expect(isMissingStorageObject(error)).toBe(false);
  });
});

describe('isSecureDocumentBucket', () => {
  const secureBucket = {
    public: false,
    file_size_limit: 10 * 1024 * 1024,
    allowed_mime_types: ['application/pdf', 'image/jpeg', 'image/png'],
  };

  it('accepts only a private bucket with the configured size and MIME restrictions', () => {
    expect(isSecureDocumentBucket(secureBucket)).toBe(true);
  });

  it.each([
    ['public bucket', { ...secureBucket, public: true }],
    ['missing size limit', { ...secureBucket, file_size_limit: null }],
    ['oversized limit', { ...secureBucket, file_size_limit: 10 * 1024 * 1024 + 1 }],
    ['missing MIME restrictions', { ...secureBucket, allowed_mime_types: null }],
    ['extra MIME type', { ...secureBucket, allowed_mime_types: [...secureBucket.allowed_mime_types, 'image/svg+xml'] }],
    ['missing allowed MIME type', { ...secureBucket, allowed_mime_types: ['application/pdf'] }],
  ])('rejects %s', (_label, config) => {
    expect(isSecureDocumentBucket(config)).toBe(false);
  });
});

describe('SupabaseDocumentStorageAdapter signed operations', () => {
  const originalBucket = process.env.SUPABASE_STORAGE_BUCKET;
  let adapter: SupabaseDocumentStorageAdapter;
  let client: {
    storage: {
      getBucket: jest.Mock<(name: string) => Promise<StorageResult<typeof secureBucketConfig>>>;
      from: ReturnType<typeof jest.fn>;
    };
  };
  let bucketApi: {
      createSignedUploadUrl: jest.Mock<(key: string, options: { upsert: boolean }) => Promise<StorageResult<{ signedUrl: string }>>>;
      createSignedUrl: jest.Mock<(key: string, expiresIn: number, options: { download: boolean }) => Promise<StorageResult<{ signedUrl: string }>>>;
      download: jest.Mock<(key: string) => Promise<StorageResult<Blob>>>;
  };

  beforeEach(() => {
    process.env.SUPABASE_STORAGE_BUCKET = 'matricula-documentos-test';
    bucketApi = {
      createSignedUploadUrl: jest.fn<(key: string, options: { upsert: boolean }) => Promise<StorageResult<{ signedUrl: string }>>>(),
      createSignedUrl: jest.fn<(key: string, expiresIn: number, options: { download: boolean }) => Promise<StorageResult<{ signedUrl: string }>>>(),
      download: jest.fn<(key: string) => Promise<StorageResult<Blob>>>(),
    };
    bucketApi.createSignedUploadUrl.mockResolvedValue({ data: { signedUrl: 'signed-upload' }, error: null });
    bucketApi.createSignedUrl.mockResolvedValue({ data: { signedUrl: 'signed-download' }, error: null });
    bucketApi.download.mockResolvedValue({ data: new Blob(['%PDF-1.7 mock']), error: null });
    client = {
      storage: {
        getBucket: jest.fn<(name: string) => Promise<StorageResult<typeof secureBucketConfig>>>().mockResolvedValue({ data: secureBucketConfig, error: null }),
        from: jest.fn().mockReturnValue(bucketApi),
      },
    };
    adapter = new SupabaseDocumentStorageAdapter();
    (adapter as unknown as { client: SupabaseClient | null }).client = client as unknown as SupabaseClient;
  });

  afterEach(() => {
    if (originalBucket === undefined) delete process.env.SUPABASE_STORAGE_BUCKET;
    else process.env.SUPABASE_STORAGE_BUCKET = originalBucket;
  });

  it('creates upload URLs with overwrite disabled for the unique version path', async () => {
    await expect(adapter.createSignedUploadUrl('request-1/unique-version.pdf')).resolves.toBe('signed-upload');
    expect(bucketApi.createSignedUploadUrl).toHaveBeenCalledWith('request-1/unique-version.pdf', { upsert: false });
    expect(client.storage.getBucket).toHaveBeenCalledWith('matricula-documentos-test');
  });

  it('creates download URLs with a 300-second expiry and does not persist them', async () => {
    await expect(adapter.createSignedDownloadUrl('request-1/unique-version.pdf')).resolves.toBe('signed-download');
    expect(bucketApi.createSignedUrl).toHaveBeenCalledWith('request-1/unique-version.pdf', 300, { download: true });
  });

  it('does not expose provider details for a failed signed-upload request', async () => {
    bucketApi.createSignedUploadUrl.mockResolvedValueOnce({ data: null, error: { message: 'provider detail' } });
    const operation = adapter.createSignedUploadUrl('request-1/unique-version.pdf');
    const error = await operation.catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as Error).message).not.toContain('provider detail');
  });

  it.each([
    ['HTTP 404', { statusCode: '404', message: 'Object not found' }],
    ['NoSuchKey', { error: 'NoSuchKey', message: 'Object not found' }],
  ])('returns expected absence for a new object reported as %s', async (_label, storageError) => {
    bucketApi.download.mockResolvedValueOnce({ data: null, error: storageError });
    await expect(adapter.downloadObject('request-1/new-object.pdf')).resolves.toBeNull();
  });

  it('returns bytes when the object exists', async () => {
    const bytes = Buffer.from('%PDF-1.7 test');
    bucketApi.download.mockResolvedValueOnce({ data: new Blob([bytes], { type: 'application/pdf' }), error: null });
    await expect(adapter.downloadObject('request-1/existing.pdf')).resolves.toMatchObject({ bytes, contentType: 'application/pdf' });
  });

  it.each([
    ['401', { statusCode: '401', message: 'Unauthorized' }],
    ['403', { statusCode: '403', message: 'Forbidden' }],
    ['500', { statusCode: '500', message: 'Storage failure' }],
  ])('keeps Storage HTTP %s as an error rather than treating it as missing', async (_status, storageError) => {
    bucketApi.download.mockResolvedValueOnce({ data: null, error: storageError });
    const failure = await adapter.downloadObject('request-1/object.pdf').catch((cause: unknown) => cause);
    expect(failure).toBeInstanceOf(ServiceUnavailableException);
    expect((failure as ServiceUnavailableException & { cause: Error }).cause.message).toContain(`HTTP ${_status}`);
    expect((failure as Error).message).not.toContain('Unauthorized');
  });
});

describe('createStorageApiKeyFetch', () => {
  it('keeps the secret API key in apikey and removes it from Bearer authorization', async () => {
    const fetchMock = jest.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
    const safeFetch = createStorageApiKeyFetch('sb_secret_test-only', fetchMock);
    await safeFetch('https://supabase.invalid/storage/v1/bucket', {
      headers: { apikey: 'sb_secret_test-only', Authorization: 'Bearer sb_secret_test-only' },
    });
    const [, init] = fetchMock.mock.calls[0] ?? [];
    const headers = new Headers(init?.headers);
    expect(headers.get('apikey')).toBe('sb_secret_test-only');
    expect(headers.has('authorization')).toBe(false);
  });

  it('preserves a real user JWT if the client has a user session token', async () => {
    const fetchMock = jest.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
    const safeFetch = createStorageApiKeyFetch('sb_secret_test-only', fetchMock);
    await safeFetch('https://supabase.invalid/storage/v1/bucket', {
      headers: { apikey: 'sb_secret_test-only', Authorization: 'Bearer user.jwt.token' },
    });
    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer user.jwt.token');
  });
});
