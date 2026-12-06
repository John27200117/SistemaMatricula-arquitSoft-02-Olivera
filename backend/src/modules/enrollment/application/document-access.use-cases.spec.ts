import { ConflictException, NotFoundException } from '@nestjs/common';
import { jest } from '@jest/globals';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import { SupabaseDocumentStorageAdapter } from '../infrastructure/supabase-document-storage.adapter.js';
import { CreateDocumentDownloadUrlUseCase } from './create-document-download-url.use-case.js';
import { GetEnrollmentRequestDocumentsUseCase } from './get-enrollment-request-documents.use-case.js';
import { ReviewRequestDocumentUseCase } from './review-request-document.use-case.js';

const asyncMock = () => jest.fn<(args: unknown) => Promise<unknown>>();
const storedPdf = Buffer.from('%PDF-1.7 file');

describe('document read, download and review use cases', () => {
  const prisma = {
    enrollmentRequest: { findFirst: asyncMock(), findUnique: asyncMock() },
    requestDocument: { findMany: asyncMock(), findFirst: asyncMock(), update: asyncMock() },
    requestDocumentReview: { create: asyncMock() },
  };
  const storage = { downloadObject: asyncMock(), createSignedDownloadUrl: asyncMock() };
  const documents = new GetEnrollmentRequestDocumentsUseCase(prisma as unknown as PrismaService);
  const download = new CreateDocumentDownloadUrlUseCase(prisma as unknown as PrismaService, storage as unknown as SupabaseDocumentStorageAdapter);
  const review = new ReviewRequestDocumentUseCase(prisma as unknown as PrismaService);

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.enrollmentRequest.findFirst.mockResolvedValue({ id: 'request-1' });
    prisma.enrollmentRequest.findUnique.mockResolvedValue({ id: 'request-1', submittedByUserId: 'guardian-1' });
    prisma.requestDocument.findMany.mockResolvedValue([{
      id: 'doc-1', requirementSetItemId: null, category: 'Complementario', version: 1,
      contentType: 'application/pdf', sizeBytes: BigInt(100), availabilityStatus: 'UNKNOWN',
      availabilityCheckedAt: null, confirmedAt: null, uploadedAt: new Date(), nextVersion: null,
      reviews: [{ id: 'review-1', reviewerUserId: 'admin-1', decision: 'OBSERVED', comment: 'Revisar', createdAt: new Date() }],
      historicalEvidenceReviews: [{ id: 'historic-review-1', evidenceTypeCode: 'CONADIS_DISABILITY_CARD', decision: 'APPROVED', justification: 'Carné comprobado.', reviewerUserId: 'admin-1', createdAt: new Date() }],
    }]);
    prisma.requestDocument.findFirst.mockResolvedValue({ id: 'doc-1', storageKey: 'private/key.pdf', availabilityStatus: 'AVAILABLE', contentType: 'application/pdf', sizeBytes: BigInt(storedPdf.length), confirmedAt: new Date(), request: { status: 'EN_REVISION' } });
    prisma.requestDocument.update.mockResolvedValue({});
    storage.downloadObject.mockResolvedValue({ bytes: storedPdf, contentType: 'application/pdf' });
    storage.createSignedDownloadUrl.mockResolvedValue('https://temporary.invalid/secret');
    prisma.requestDocumentReview.create.mockResolvedValue({ id: 'review-2', requestDocumentId: 'doc-1', reviewerUserId: 'admin-1', decision: 'APPROVED', comment: null, createdAt: new Date() });
  });

  it('filters own document lists by request owner and omits reviewer identity and storage key', async () => {
    const [document] = await documents.executeOwn('request-1', 'guardian-1');
    expect(prisma.enrollmentRequest.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'request-1', submittedByUserId: 'guardian-1' } }));
    expect(document).toMatchObject({ reviewStatus: 'OBSERVED', availabilityStatus: 'UNKNOWN', isCurrentVersion: true });
    expect(document.reviews[0]).not.toHaveProperty('reviewerUserId');
    expect(document).not.toHaveProperty('storageKey');
    expect(document).not.toHaveProperty('historicalEvidenceReviews');
    expect(prisma.requestDocument.update).not.toHaveBeenCalled();
    expect(storage.downloadObject).not.toHaveBeenCalled();
  });

  it('does not allow another user to list documents', async () => {
    prisma.enrollmentRequest.findFirst.mockResolvedValueOnce(null);
    await expect(documents.executeOwn('request-1', 'other')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.requestDocument.findMany).not.toHaveBeenCalled();
  });

  it('returns admin review identity only from the admin listing', async () => {
    const [document] = await documents.executeAdmin('request-1');
    expect(document.reviews[0]).toMatchObject({ reviewerUserId: 'admin-1', decision: 'OBSERVED' });
    expect(document).not.toHaveProperty('storageKey');
    expect(document.historicalEvidenceReviews).toMatchObject([{ evidenceTypeCode: 'CONADIS_DISABILITY_CARD', decision: 'APPROVED', reviewerUserId: 'admin-1' }]);
  });

  it('creates a 5-minute download URL only after ownership and file-presence checks', async () => {
    const response = await download.execute('request-1', 'doc-1', 'guardian-1', ['APODERADO']);
    expect(storage.downloadObject).toHaveBeenCalledWith('private/key.pdf');
    expect(storage.createSignedDownloadUrl).toHaveBeenCalledWith('private/key.pdf');
    expect(response).toEqual({ downloadUrl: 'https://temporary.invalid/secret', expiresInSeconds: 300 });
    expect(response).not.toHaveProperty('storageKey');
    expect(prisma.requestDocument.update).toHaveBeenCalledWith({
      where: { id: 'doc-1' },
      data: { availabilityStatus: 'AVAILABLE', availabilityCheckedAt: expect.any(Date) },
    });
  });

  it('does not set confirmation when a physically present document has no confirmedAt', async () => {
    prisma.requestDocument.findFirst.mockResolvedValueOnce({
      id: 'doc-1', storageKey: 'private/key.pdf', availabilityStatus: 'UNKNOWN',
      contentType: 'application/pdf', sizeBytes: BigInt(storedPdf.length), confirmedAt: null,
    });

    await expect(download.execute('request-1', 'doc-1', 'guardian-1', ['APODERADO']))
      .resolves.toEqual({ downloadUrl: 'https://temporary.invalid/secret', expiresInSeconds: 300 });

    expect(prisma.requestDocument.update).not.toHaveBeenCalled();
    expect(storage.createSignedDownloadUrl).toHaveBeenCalledWith('private/key.pdf');
  });

  it('keeps legacy documents with incomplete metadata unconfirmed during a successful download', async () => {
    prisma.requestDocument.findFirst.mockResolvedValueOnce({
      id: 'legacy-doc', storageKey: 'private/legacy.pdf', availabilityStatus: 'UNKNOWN',
      contentType: null, sizeBytes: null, confirmedAt: null,
    });

    await expect(download.execute('request-1', 'legacy-doc', 'guardian-1', ['APODERADO']))
      .resolves.toEqual({ downloadUrl: 'https://temporary.invalid/secret', expiresInSeconds: 300 });

    expect(prisma.requestDocument.update).not.toHaveBeenCalled();
    expect(prisma.requestDocument.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'legacy-doc', requestId: 'request-1' },
    }));
  });

  it('preserves an existing confirmation timestamp when checking a download', async () => {
    const originalConfirmedAt = new Date('2026-11-20T15:30:00.000Z');
    prisma.requestDocument.findFirst.mockResolvedValueOnce({
      id: 'doc-1', storageKey: 'private/key.pdf', availabilityStatus: 'UNKNOWN',
      contentType: 'application/pdf', sizeBytes: BigInt(storedPdf.length), confirmedAt: originalConfirmedAt,
    });

    await download.execute('request-1', 'doc-1', 'guardian-1', ['APODERADO']);

    expect(prisma.requestDocument.update).toHaveBeenCalledWith({
      where: { id: 'doc-1' },
      data: { availabilityStatus: 'AVAILABLE', availabilityCheckedAt: expect.any(Date) },
    });
    expect(prisma.requestDocument.update.mock.calls[0]?.[0]).not.toHaveProperty('data.confirmedAt');
    expect(originalConfirmedAt.toISOString()).toBe('2026-11-20T15:30:00.000Z');
  });

  it('allows an administrator and rejects unrelated accounts for downloads', async () => {
    await expect(download.execute('request-1', 'doc-1', 'admin-1', ['ADMINISTRADOR'])).resolves.toMatchObject({ expiresInSeconds: 300 });
    await expect(download.execute('request-1', 'doc-1', 'other', ['APODERADO'])).rejects.toBeInstanceOf(NotFoundException);
  });

  it('marks a missing object unavailable and refuses a download URL', async () => {
    prisma.requestDocument.findFirst.mockResolvedValueOnce({
      id: 'doc-1', storageKey: 'private/key.pdf', availabilityStatus: 'UNKNOWN',
      contentType: 'application/pdf', sizeBytes: BigInt(storedPdf.length), confirmedAt: null,
    });
    storage.downloadObject.mockResolvedValueOnce(null);
    await expect(download.execute('request-1', 'doc-1', 'guardian-1', ['APODERADO'])).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.requestDocument.update).toHaveBeenCalledWith(expect.objectContaining({ data: { availabilityStatus: 'MISSING', availabilityCheckedAt: expect.any(Date) } }));
    expect(prisma.requestDocument.update.mock.calls[0]?.[0]).not.toHaveProperty('data.confirmedAt');
    expect(storage.createSignedDownloadUrl).not.toHaveBeenCalled();
  });

  it('does not update confirmation or availability when Storage inspection fails', async () => {
    storage.downloadObject.mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(download.execute('request-1', 'doc-1', 'guardian-1', ['APODERADO'])).rejects.toThrow('storage unavailable');
    expect(prisma.requestDocument.update).not.toHaveBeenCalled();
    expect(storage.createSignedDownloadUrl).not.toHaveBeenCalled();
  });

  it('keeps a document unconfirmed if signed URL creation fails after physical validation', async () => {
    prisma.requestDocument.findFirst.mockResolvedValueOnce({
      id: 'doc-1', storageKey: 'private/key.pdf', availabilityStatus: 'UNKNOWN',
      contentType: 'application/pdf', sizeBytes: BigInt(storedPdf.length), confirmedAt: null,
    });
    storage.createSignedDownloadUrl.mockRejectedValueOnce(new Error('signed URL failure'));
    await expect(download.execute('request-1', 'doc-1', 'guardian-1', ['APODERADO'])).rejects.toThrow('signed URL failure');
    expect(prisma.requestDocument.update).not.toHaveBeenCalled();
  });

  it('records manual review under the authenticated administrator and rejects unavailable files', async () => {
    await review.execute('request-1', 'doc-1', 'admin-1', { decision: 'APPROVED' });
    expect(prisma.requestDocumentReview.create).toHaveBeenCalledWith(expect.objectContaining({ data: { requestDocumentId: 'doc-1', reviewerUserId: 'admin-1', decision: 'APPROVED', verifiedEvidenceTypeCode: null, comment: null } }));
    prisma.requestDocument.findFirst.mockResolvedValueOnce({ id: 'doc-1', confirmedAt: null, availabilityStatus: 'UNKNOWN', request: { status: 'PENDIENTE' } });
    await expect(review.execute('request-1', 'doc-1', 'admin-1', { decision: 'APPROVED' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('requires an administrator-verified authorized alternative for disability evidence', async () => {
    prisma.requestDocument.findFirst.mockResolvedValueOnce({
      id: 'doc-disability', confirmedAt: new Date(), availabilityStatus: 'AVAILABLE', evidenceTypeCode: 'CONADIS_DISABILITY_CARD',
      requirementSetItem: { code: 'DISABILITY_EVIDENCE', disabilityEvidenceTypes: [{ evidenceTypeCode: 'CONADIS_DISABILITY_CARD' }] },
      request: { status: 'EN_REVISION' },
    });
    await review.execute('request-1', 'doc-disability', 'admin-1', { decision: 'APPROVED', verifiedEvidenceTypeCode: 'CONADIS_DISABILITY_CARD' } as any);
    expect(prisma.requestDocumentReview.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ verifiedEvidenceTypeCode: 'CONADIS_DISABILITY_CARD' }) }));

    prisma.requestDocument.findFirst.mockResolvedValueOnce({
      id: 'doc-disability', confirmedAt: new Date(), availabilityStatus: 'AVAILABLE', evidenceTypeCode: 'CONADIS_DISABILITY_CARD',
      requirementSetItem: { code: 'DISABILITY_EVIDENCE', disabilityEvidenceTypes: [{ evidenceTypeCode: 'IPRESS_DISABILITY_CERTIFICATE' }] },
      request: { status: 'EN_REVISION' },
    });
    await expect(review.execute('request-1', 'doc-disability', 'admin-1', { decision: 'APPROVED', verifiedEvidenceTypeCode: 'CONADIS_DISABILITY_CARD' } as any)).rejects.toBeInstanceOf(ConflictException);
  });

  it('does not allow disability alternatives on another requirement', async () => {
    prisma.requestDocument.findFirst.mockResolvedValueOnce({ id: 'doc-other', confirmedAt: new Date(), availabilityStatus: 'AVAILABLE', evidenceTypeCode: null, requirementSetItem: { code: 'IDENTITY', disabilityEvidenceTypes: [] }, request: { status: 'EN_REVISION' } });
    await expect(review.execute('request-1', 'doc-other', 'admin-1', { decision: 'APPROVED', verifiedEvidenceTypeCode: 'CONADIS_DISABILITY_CARD' } as any)).rejects.toBeInstanceOf(ConflictException);
  });
});
