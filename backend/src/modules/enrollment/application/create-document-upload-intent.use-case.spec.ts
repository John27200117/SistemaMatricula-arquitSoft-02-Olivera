import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { jest } from '@jest/globals';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import { SupabaseDocumentStorageAdapter } from '../infrastructure/supabase-document-storage.adapter.js';
import { CreateDocumentUploadIntentUseCase } from './create-document-upload-intent.use-case.js';

const asyncMock = () => jest.fn<(args: unknown) => Promise<unknown>>();

describe('CreateDocumentUploadIntentUseCase', () => {
  const prisma = {
    enrollmentRequest: { findUnique: asyncMock() },
    requirementSetItem: { findFirst: asyncMock() },
    requestDocument: { findFirst: asyncMock() },
    documentUploadIntent: { create: asyncMock() },
  };
  const storage = { assertConfigured: jest.fn(), createSignedUploadUrl: asyncMock() };
  let useCase: CreateDocumentUploadIntentUseCase;
  const dto = { fileExtension: 'pdf', contentType: 'application/pdf', sizeBytes: 10 } as const;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.enrollmentRequest.findUnique.mockResolvedValue({ id: 'request-1', submittedByUserId: 'guardian-1', requirementSetId: 'set-1', status: 'PENDIENTE' });
    prisma.requirementSetItem.findFirst.mockResolvedValue({ id: 'item-1' });
    prisma.requestDocument.findFirst.mockResolvedValue(null);
    prisma.documentUploadIntent.create.mockResolvedValue({ id: 'intent-1', expiresAt: new Date(Date.now() + 60_000) });
    storage.createSignedUploadUrl.mockResolvedValue('https://signed-upload.invalid/token');
    useCase = new CreateDocumentUploadIntentUseCase(prisma as unknown as PrismaService, storage as unknown as SupabaseDocumentStorageAdapter);
  });

  it('checks ownership, derives the requirement set, creates only an intent and returns no storageKey', async () => {
    const result = await useCase.execute('request-1', 'guardian-1', { ...dto, requirementSetItemId: 'item-1' });
    expect(prisma.enrollmentRequest.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'request-1' } }));
    expect(prisma.documentUploadIntent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ requestId: 'request-1', requirementSetId: 'set-1', requirementSetItemId: 'item-1', requestedByUserId: 'guardian-1' }),
    }));
    expect(prisma.requestDocument).not.toHaveProperty('create');
    expect(result).toHaveProperty('uploadIntentId', 'intent-1');
    expect(result).not.toHaveProperty('storageKey');
    expect(storage.createSignedUploadUrl).toHaveBeenCalledTimes(1);
    expect(storage.createSignedUploadUrl).toHaveBeenCalledWith(expect.stringMatching(/^request-1\/[0-9a-f-]{36}\.pdf$/i));
  });

  it('uses a different opaque storage path for each replacement version', async () => {
    await useCase.execute('request-1', 'guardian-1', { ...dto });
    prisma.requestDocument.findFirst.mockResolvedValueOnce({ id: 'document-1', requirementSetItemId: null, category: null, versionSeriesId: 'series-1' })
      .mockResolvedValueOnce(null);
    await useCase.execute('request-1', 'guardian-1', { ...dto, replacesDocumentId: 'document-1' });
    const firstKey = storage.createSignedUploadUrl.mock.calls[0][0];
    const secondKey = storage.createSignedUploadUrl.mock.calls[1][0];
    expect(firstKey).not.toBe(secondKey);
    expect(firstKey).toMatch(/^request-1\/[0-9a-f-]{36}\.pdf$/i);
    expect(secondKey).toMatch(/^request-1\/[0-9a-f-]{36}\.pdf$/i);
  });

  it('rejects another guardian without creating an intent', async () => {
    await expect(useCase.execute('request-1', 'other-user', { ...dto })).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.documentUploadIntent.create).not.toHaveBeenCalled();
  });

  it('rejects finalized or in-review requests', async () => {
    prisma.enrollmentRequest.findUnique.mockResolvedValueOnce({ id: 'request-1', submittedByUserId: 'guardian-1', requirementSetId: 'set-1', status: 'EN_REVISION' });
    await expect(useCase.execute('request-1', 'guardian-1', { ...dto })).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.documentUploadIntent.create).not.toHaveBeenCalled();
  });

  it('rejects a requirement from a different set', async () => {
    prisma.requirementSetItem.findFirst.mockResolvedValueOnce(null);
    await expect(useCase.execute('request-1', 'guardian-1', { ...dto, requirementSetItemId: 'foreign-item' })).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.documentUploadIntent.create).not.toHaveBeenCalled();
  });

  it.each(['IPRESS_DISABILITY_CERTIFICATE', 'AUTHORIZED_HEALTH_CERTIFICATE', 'CONADIS_DISABILITY_CARD'])('persists the selected authorized disability alternative %s', async (evidenceTypeCode) => {
    prisma.requirementSetItem.findFirst.mockResolvedValueOnce({ id: 'item-1', code: 'DISABILITY_EVIDENCE', disabilityEvidenceTypes: [{ evidenceTypeCode }] });
    await useCase.execute('request-1', 'guardian-1', { ...dto, requirementSetItemId: 'item-1', evidenceTypeCode } as any);
    expect(prisma.documentUploadIntent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ evidenceTypeCode }) }));
  });

  it('rejects missing, unauthorized, and non-disability evidence alternatives', async () => {
    prisma.requirementSetItem.findFirst.mockResolvedValueOnce({ id: 'item-1', code: 'DISABILITY_EVIDENCE', disabilityEvidenceTypes: [] });
    await expect(useCase.execute('request-1', 'guardian-1', { ...dto, requirementSetItemId: 'item-1', evidenceTypeCode: 'CONADIS_DISABILITY_CARD' } as any)).rejects.toThrow(ConflictException);
    prisma.requirementSetItem.findFirst.mockResolvedValueOnce({ id: 'item-1', code: 'DISABILITY_EVIDENCE', disabilityEvidenceTypes: [] });
    await expect(useCase.execute('request-1', 'guardian-1', { ...dto, requirementSetItemId: 'item-1' } as any)).rejects.toThrow(ConflictException);
    prisma.requirementSetItem.findFirst.mockResolvedValueOnce({ id: 'item-1', code: 'IDENTITY', disabilityEvidenceTypes: [] });
    await expect(useCase.execute('request-1', 'guardian-1', { ...dto, requirementSetItemId: 'item-1', evidenceTypeCode: 'CONADIS_DISABILITY_CARD' } as any)).rejects.toThrow(ConflictException);
  });

  it('rejects replacing a document that is not the latest version', async () => {
    prisma.requestDocument.findFirst.mockResolvedValueOnce({ id: 'doc-1', requirementSetItemId: null, category: 'Complementario', versionSeriesId: 'series-1' })
      .mockResolvedValueOnce({ id: 'doc-2' });
    await expect(useCase.execute('request-1', 'guardian-1', { ...dto, replacesDocumentId: 'doc-1' })).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.documentUploadIntent.create).not.toHaveBeenCalled();
  });

  it('rejects a replacement target that is not found within the same request and requirement set', async () => {
    prisma.requestDocument.findFirst.mockResolvedValueOnce(null);
    await expect(useCase.execute('request-1', 'guardian-1', { ...dto, replacesDocumentId: 'foreign-document' }))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.requestDocument.findFirst).toHaveBeenCalledWith({
      where: { id: 'foreign-document', requestId: 'request-1', requirementSetId: 'set-1' },
      select: { id: true, requirementSetItemId: true, evidenceTypeCode: true, category: true, versionSeriesId: true },
    });
    expect(prisma.documentUploadIntent.create).not.toHaveBeenCalled();
  });

  it('rejects changing the requirement when replacing a document', async () => {
    prisma.requestDocument.findFirst.mockResolvedValueOnce({
      id: 'document-1', requirementSetItemId: 'item-2', category: null, versionSeriesId: 'series-1',
    }).mockResolvedValueOnce(null);
    await expect(useCase.execute('request-1', 'guardian-1', {
      ...dto, requirementSetItemId: 'item-1', replacesDocumentId: 'document-1',
    })).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.documentUploadIntent.create).not.toHaveBeenCalled();
  });
});
