import { ConflictException, NotFoundException } from '@nestjs/common';
import { jest } from '@jest/globals';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import { SupabaseDocumentStorageAdapter } from '../infrastructure/supabase-document-storage.adapter.js';
import { ConfirmDocumentUploadUseCase } from './confirm-document-upload.use-case.js';

const asyncMock = () => jest.fn<(args: unknown) => Promise<unknown>>();

describe('ConfirmDocumentUploadUseCase', () => {
  const objectBytes = Buffer.alloc(633);
  objectBytes.write('%PDF-1.7 test file');
  const intent = {
    id: 'intent-1', requestId: 'request-1', requirementSetId: 'set-1', requirementSetItemId: 'item-1',
    requestedByUserId: 'guardian-1', storageKey: 'private/key.pdf', fileExtension: 'pdf', category: null,
    declaredContentType: 'application/pdf', declaredSizeBytes: BigInt(objectBytes.length), versionSeriesId: 'series-1',
    supersedesDocumentId: null, expiresAt: new Date(Date.now() + 60_000), confirmedAt: null, resultingDocument: null,
  };
  const createdDocument = {
    id: 'document-1', requirementSetItemId: 'item-1', category: null, version: 1,
    contentType: 'application/pdf', sizeBytes: BigInt(objectBytes.length), availabilityStatus: 'AVAILABLE',
    uploadedAt: new Date(), confirmedAt: new Date(),
  };
  const tx = {
    documentUploadIntent: { findUnique: asyncMock(), updateMany: asyncMock() },
    enrollmentRequest: { findFirst: asyncMock() },
    requestDocument: { findUnique: asyncMock(), findFirst: asyncMock(), aggregate: asyncMock(), create: asyncMock() },
  };
  const prisma = {
    documentUploadIntent: { findFirst: asyncMock() },
    enrollmentRequest: { findFirst: asyncMock() },
    requestDocument: { findUnique: asyncMock() },
    $transaction: jest.fn(async (callback: (transaction: typeof tx) => unknown) => callback(tx)),
  };
  const storage = { downloadObject: asyncMock() };
  let useCase: ConfirmDocumentUploadUseCase;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.documentUploadIntent.findFirst.mockResolvedValue(intent);
    prisma.enrollmentRequest.findFirst.mockResolvedValue({ id: 'request-1', status: 'PENDIENTE' });
    tx.documentUploadIntent.findUnique.mockResolvedValue(intent);
    tx.documentUploadIntent.updateMany.mockResolvedValue({ count: 1 });
    tx.enrollmentRequest.findFirst.mockResolvedValue({ status: 'PENDIENTE' });
    tx.requestDocument.findUnique.mockResolvedValue(null);
    tx.requestDocument.findFirst.mockResolvedValue(null);
    tx.requestDocument.aggregate.mockResolvedValue({ _max: { version: null } });
    tx.requestDocument.create.mockResolvedValue(createdDocument);
    storage.downloadObject.mockResolvedValue({ bytes: objectBytes, contentType: 'application/pdf' });
    useCase = new ConfirmDocumentUploadUseCase(prisma as unknown as PrismaService, storage as unknown as SupabaseDocumentStorageAdapter);
  });

  it('registers metadata only after confirming and validating the stored object', async () => {
    const result = await useCase.execute('request-1', 'intent-1', 'guardian-1');
    expect(storage.downloadObject).toHaveBeenCalledWith(intent.storageKey);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.requestDocument.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ storageKey: intent.storageKey, version: 1, availabilityStatus: 'AVAILABLE', confirmedAt: expect.any(Date), uploadedByUserId: 'guardian-1' }),
    }));
    expect(result).toMatchObject({ id: 'document-1', availabilityStatus: 'AVAILABLE', reviewStatus: 'PENDING_REVIEW' });
    expect(result).not.toHaveProperty('storageKey');
  });

  it('does not create metadata when the physical object is missing', async () => {
    storage.downloadObject.mockResolvedValueOnce(null);
    await expect(useCase.execute('request-1', 'intent-1', 'guardian-1')).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('does not create metadata when the signature does not match the declaration', async () => {
    storage.downloadObject.mockResolvedValueOnce({ bytes: Buffer.from('not a PDF'), contentType: 'application/pdf' });
    await expect(useCase.execute('request-1', 'intent-1', 'guardian-1')).rejects.toBeInstanceOf(Error);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('confirms a physically uploaded 633-byte PDF only when its stored size matches the intent', async () => {
    expect(intent.declaredSizeBytes).toBe(BigInt(633));
    expect(objectBytes.byteLength).toBe(633);
    const result = await useCase.execute('request-1', 'intent-1', 'guardian-1');
    expect(result.sizeBytes).toBe(633);
    expect(tx.requestDocument.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ sizeBytes: BigInt(633), contentType: 'application/pdf' }),
    }));
  });

  it('rejects confirmation when the uploaded object length differs from the intent and writes no metadata', async () => {
    storage.downloadObject.mockResolvedValueOnce({ bytes: Buffer.from('%PDF-1.7 short'), contentType: 'application/pdf' });
    await expect(useCase.execute('request-1', 'intent-1', 'guardian-1')).rejects.toBeInstanceOf(Error);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.requestDocument.create).not.toHaveBeenCalled();
  });

  it('does not confirm another user’s intent', async () => {
    prisma.documentUploadIntent.findFirst.mockResolvedValueOnce(null);
    await expect(useCase.execute('request-1', 'intent-1', 'other-user')).rejects.toBeInstanceOf(NotFoundException);
    expect(storage.downloadObject).not.toHaveBeenCalled();
  });

  it('rejects an expired intent before consulting Storage or opening a transaction', async () => {
    prisma.documentUploadIntent.findFirst.mockResolvedValueOnce({ ...intent, expiresAt: new Date(Date.now() - 1) });
    await expect(useCase.execute('request-1', 'intent-1', 'guardian-1')).rejects.toBeInstanceOf(ConflictException);
    expect(storage.downloadObject).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.requestDocument.create).not.toHaveBeenCalled();
  });

  it('rejects the exact expiration boundary', async () => {
    const boundary = new Date('2026-12-03T12:00:00.000Z');
    jest.useFakeTimers();
    jest.setSystemTime(boundary);
    try {
      prisma.documentUploadIntent.findFirst.mockResolvedValueOnce({ ...intent, expiresAt: boundary });
      await expect(useCase.execute('request-1', 'intent-1', 'guardian-1')).rejects.toBeInstanceOf(ConflictException);
      expect(storage.downloadObject).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('atomically rejects an intent that expires after the initial read but before the claim', async () => {
    const expiry = new Date(Date.now() + 60_000);
    prisma.documentUploadIntent.findFirst.mockResolvedValueOnce({ ...intent, expiresAt: expiry });
    tx.documentUploadIntent.updateMany.mockResolvedValueOnce({ count: 0 });
    tx.requestDocument.findUnique.mockResolvedValueOnce(null);

    await expect(useCase.execute('request-1', 'intent-1', 'guardian-1')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.documentUploadIntent.updateMany).toHaveBeenCalledWith({
      where: { id: 'intent-1', confirmedAt: null, expiresAt: { gt: expect.any(Date) } },
      data: { confirmedAt: expect.any(Date) },
    });
    expect(tx.requestDocument.create).not.toHaveBeenCalled();
  });

  it('returns the existing document on a repeated confirmation without creating duplicate metadata', async () => {
    prisma.documentUploadIntent.findFirst.mockResolvedValueOnce({ ...intent, resultingDocument: createdDocument });
    tx.requestDocument.findUnique.mockResolvedValueOnce(createdDocument);
    const result = await useCase.execute('request-1', 'intent-1', 'guardian-1');

    expect(result).toMatchObject({ id: createdDocument.id, version: 1 });
    expect(storage.downloadObject).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.requestDocument.create).not.toHaveBeenCalled();
  });

  it('allows only one document when two confirmations race', async () => {
    tx.documentUploadIntent.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    // Models the row visible after the competing transaction commits.
    tx.requestDocument.findUnique.mockResolvedValueOnce(createdDocument);

    const results = await Promise.all([
      useCase.execute('request-1', 'intent-1', 'guardian-1'),
      useCase.execute('request-1', 'intent-1', 'guardian-1'),
    ]);

    expect(results.map((result) => result.id)).toEqual([createdDocument.id, createdDocument.id]);
    expect(tx.documentUploadIntent.updateMany).toHaveBeenCalledTimes(2);
    expect(tx.requestDocument.create).toHaveBeenCalledTimes(1);
  });

  it('creates the next immutable version and leaves it pending review', async () => {
    const replacementIntent = { ...intent, supersedesDocumentId: 'document-previous' };
    prisma.documentUploadIntent.findFirst.mockResolvedValueOnce(replacementIntent);
    tx.documentUploadIntent.findUnique.mockResolvedValueOnce(replacementIntent);
    tx.requestDocument.findFirst.mockResolvedValueOnce({ id: 'document-previous' });
    tx.requestDocument.aggregate.mockResolvedValueOnce({ _max: { version: 2 } });
    tx.requestDocument.create.mockResolvedValueOnce({ ...createdDocument, id: 'document-3', version: 3 });

    const result = await useCase.execute('request-1', 'intent-1', 'guardian-1');
    expect(tx.requestDocument.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ version: 3, supersedesDocumentId: 'document-previous', versionSeriesId: 'series-1' }),
    }));
    expect(result).toMatchObject({ id: 'document-3', version: 3, reviewStatus: 'PENDING_REVIEW' });
  });

  it('does not use an intent belonging to another request for replacement', async () => {
    prisma.documentUploadIntent.findFirst.mockResolvedValueOnce(null);
    await expect(useCase.execute('request-1', 'foreign-intent', 'guardian-1')).rejects.toBeInstanceOf(NotFoundException);
    expect(storage.downloadObject).not.toHaveBeenCalled();
    expect(tx.requestDocument.create).not.toHaveBeenCalled();
  });

  it.each([
    ['another requirement', { requirementSetItemId: 'other-item' }],
    ['another version series', { versionSeriesId: 'other-series' }],
  ])('does not create a replacement when the prior document fails the %s check', async (_label, intentOverrides) => {
    const replacementIntent = { ...intent, supersedesDocumentId: 'document-previous', ...intentOverrides };
    prisma.documentUploadIntent.findFirst.mockResolvedValueOnce(replacementIntent);
    tx.documentUploadIntent.findUnique.mockResolvedValueOnce(replacementIntent);
    tx.requestDocument.findFirst.mockResolvedValueOnce(null);

    await expect(useCase.execute('request-1', 'intent-1', 'guardian-1')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.requestDocument.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: 'document-previous', requestId: 'request-1', requirementSetId: 'set-1',
        requirementSetItemId: replacementIntent.requirementSetItemId,
        versionSeriesId: replacementIntent.versionSeriesId, nextVersion: null,
      }),
    }));
    expect(tx.requestDocument.create).not.toHaveBeenCalled();
  });
});
