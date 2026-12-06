import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { MAX_DOCUMENT_BYTES } from './document-file-validator.js';

const ALLOWED_BUCKET_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
]);

export function isSecureDocumentBucket(bucket: {
  public: boolean;
  file_size_limit?: number | null;
  allowed_mime_types?: string[] | null;
}): boolean {
  const allowedTypes = bucket.allowed_mime_types;
  return (
    bucket.public === false &&
    typeof bucket.file_size_limit === 'number' &&
    bucket.file_size_limit > 0 &&
    bucket.file_size_limit <= MAX_DOCUMENT_BYTES &&
    Array.isArray(allowedTypes) &&
    allowedTypes.length === ALLOWED_BUCKET_MIME_TYPES.size &&
    allowedTypes.every((type) => ALLOWED_BUCKET_MIME_TYPES.has(type))
  );
}

export interface StoredDocumentObject {
  bytes: Buffer;
  contentType: string | null;
}

interface StorageObjectError {
  statusCode?: string | number;
  error?: string;
  name?: string;
}

export function isMissingStorageObject(error: StorageObjectError): boolean {
  return String(error.statusCode ?? '') === '404' || error.error === 'NoSuchKey' || error.name === 'NoSuchKey';
}

/** New sb_secret keys belong in apikey, not Authorization as a JWT bearer. */
export function createStorageApiKeyFetch(
  secretKey: string,
  fetchImplementation: typeof fetch = fetch,
): typeof fetch {
  return async (input, init) => {
    const headers = new Headers(init?.headers);
    if (headers.get('authorization') === `Bearer ${secretKey}`) {
      headers.delete('authorization');
    }
    return fetchImplementation(input, { ...init, headers });
  };
}

@Injectable()
export class SupabaseDocumentStorageAdapter {
  private client: SupabaseClient | null = null;

  assertConfigured(): void {
    this.getClient();
    if (!process.env.SUPABASE_STORAGE_BUCKET) throw this.unavailable();
  }

  async createSignedUploadUrl(storageKey: string): Promise<string> {
    await this.assertPrivateBucket();
    const { data, error } = await this.bucket().createSignedUploadUrl(storageKey, { upsert: false });
    if (error || !data?.signedUrl) throw this.unavailable();
    return data.signedUrl;
  }

  async downloadObject(storageKey: string): Promise<StoredDocumentObject | null> {
    await this.assertPrivateBucket();
    const { data, error } = await this.bucket().download(storageKey);
    if (error) {
      if (isMissingStorageObject(error)) return null;
      throw this.storageUnavailable(error);
    }
    if (!data || data.size > MAX_DOCUMENT_BYTES) {
      throw this.unavailable();
    }
    return {
      bytes: Buffer.from(await data.arrayBuffer()),
      contentType: data.type || null,
    };
  }

  async createSignedDownloadUrl(storageKey: string): Promise<string> {
    await this.assertPrivateBucket();
    const { data, error } = await this.bucket().createSignedUrl(storageKey, 300, { download: true });
    if (error || !data?.signedUrl) throw this.unavailable();
    return data.signedUrl;
  }

  private bucket() {
    const client = this.getClient();
    const bucketName = process.env.SUPABASE_STORAGE_BUCKET;
    if (!bucketName) throw this.unavailable();
    return client.storage.from(bucketName);
  }

  private async assertPrivateBucket(): Promise<void> {
    const client = this.getClient();
    const bucketName = process.env.SUPABASE_STORAGE_BUCKET;
    if (!bucketName) throw this.unavailable();

    const { data, error } = await client.storage.getBucket(bucketName);
    if (error || !data || !isSecureDocumentBucket(data)) {
      throw this.unavailable();
    }
  }

  private getClient(): SupabaseClient {
    if (this.client) return this.client;
    const url = process.env.SUPABASE_URL;
    const secretKey = process.env.SUPABASE_STORAGE_SECRET_KEY;
    if (!url || !secretKey) throw this.unavailable();
    this.client = createClient(url, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      global: { fetch: createStorageApiKeyFetch(secretKey) },
    });
    return this.client;
  }

  private unavailable(): ServiceUnavailableException {
    // Never return provider error details, object keys, or credentials to the caller.
    return new ServiceUnavailableException('El servicio de almacenamiento documental no está disponible.');
  }

  private storageUnavailable(error: StorageObjectError): ServiceUnavailableException {
    const status = String(error.statusCode ?? '').match(/^\d{3}$/)?.[0];
    const code = error.error?.match(/^[A-Za-z0-9_-]{1,64}$/)?.[0];
    const diagnostic = [status ? `HTTP ${status}` : null, code ? `code ${code}` : null].filter(Boolean).join(', ');
    const cause = new Error(`Supabase Storage object lookup failed${diagnostic ? ` (${diagnostic})` : ''}.`);
    return new ServiceUnavailableException(
      'El servicio de almacenamiento documental no está disponible.',
      { cause },
    );
  }
}
