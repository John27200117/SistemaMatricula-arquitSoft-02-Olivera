import { jest } from '@jest/globals';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { ReviewHistoricalDocumentEvidenceUseCase } from './review-historical-document-evidence.use-case.js';

const evidenceTypes = [
  'IPRESS_DISABILITY_CERTIFICATE',
  'AUTHORIZED_HEALTH_CERTIFICATE',
  'CONADIS_DISABILITY_CARD',
] as const;
const asyncMock = () => jest.fn<(...args: any[]) => Promise<any>>();

describe('ReviewHistoricalDocumentEvidenceUseCase', () => {
  let tx: any;
  let prisma: any;
  let useCase: ReviewHistoricalDocumentEvidenceUseCase;

  beforeEach(() => {
    tx = {
      userRole: { findFirst: asyncMock().mockResolvedValue({ userId: 'admin-1' }) },
      $queryRaw: asyncMock().mockResolvedValue([{ id: 'period-1' }]),
      enrollmentRequest: { findUnique: asyncMock().mockResolvedValue({ status: 'APROBADA', requirementSetId: 'set-1', enrollment: { disabilityPriorityEligible: null } }) },
      requestDocument: { findFirst: asyncMock().mockResolvedValue({ id: 'doc-1', requestId: 'request-1', requirementSetId: 'set-1', requirementSetItemId: 'item-1', evidenceTypeCode: null, confirmedAt: new Date(), availabilityStatus: 'AVAILABLE', nextVersion: null, requirementSetItem: { code: 'DISABILITY_EVIDENCE' } }) },
      historicalRequirementEvidenceCompatibility: { findUnique: asyncMock().mockResolvedValue({ evidenceTypeCode: evidenceTypes[0] }) },
      historicalDocumentEvidenceReview: { create: asyncMock().mockImplementation(async ({ data }: any) => ({ id: 'review-1', ...data, createdAt: new Date() })) },
    };
    prisma = { $transaction: jest.fn(async (callback: (client: any) => Promise<unknown>) => callback(tx)) };
    useCase = new ReviewHistoricalDocumentEvidenceUseCase(prisma as any);
  });

  it.each(evidenceTypes)('accepts an explicitly authorized historical alternative: %s', async (evidenceTypeCode) => {
    tx.historicalRequirementEvidenceCompatibility.findUnique.mockResolvedValue({ evidenceTypeCode });
    await expect(useCase.execute('request-1', 'doc-1', 'admin-1', {
      decision: 'APPROVED', evidenceTypeCode, justification: 'Alternativa comprobada en expediente físico.',
    } as any)).resolves.toMatchObject({ evidenceTypeCode, decision: 'APPROVED', reviewerUserId: 'admin-1' });
    expect(tx.historicalDocumentEvidenceReview.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      requestDocumentId: 'doc-1', requestId: 'request-1', requirementSetId: 'set-1', requirementSetItemId: 'item-1',
      evidenceTypeCode, reviewerUserId: 'admin-1',
    }) }));
    expect(tx).not.toHaveProperty('enrollment');
  });

  it('appends OBSERVED historical review without changing original document or classifying enrollment', async () => {
    await useCase.execute('request-1', 'doc-1', 'admin-1', { decision: 'OBSERVED', evidenceTypeCode: evidenceTypes[1], justification: 'La copia no permite comprobar los datos.' } as any);
    expect(tx.historicalDocumentEvidenceReview.create).toHaveBeenCalled();
    expect(tx.requestDocument).not.toHaveProperty('update');
    expect(tx.enrollmentRequestAssessment?.create).toBeUndefined();
  });

  it('rejects an alternative that is not allowed for the exact historical item and set', async () => {
    tx.historicalRequirementEvidenceCompatibility.findUnique.mockResolvedValue(null);
    await expect(useCase.execute('request-1', 'doc-1', 'admin-1', { decision: 'APPROVED', evidenceTypeCode: evidenceTypes[2], justification: 'Revisada.' } as any)).rejects.toThrow(ConflictException);
    expect(tx.historicalDocumentEvidenceReview.create).not.toHaveBeenCalled();
  });

  it.each([
    { evidenceTypeCode: evidenceTypes[0], evidenceType: null },
    { evidenceTypeCode: null, requirementSetItem: { code: 'OTHER' } },
    { confirmedAt: null },
    { availabilityStatus: 'UNKNOWN' },
    { nextVersion: { id: 'successor' } },
  ])('rejects historical documents outside the allowed evidence state', async (overrides) => {
    tx.requestDocument.findFirst.mockResolvedValue({ id: 'doc-1', requestId: 'request-1', requirementSetId: 'set-1', requirementSetItemId: 'item-1', evidenceTypeCode: null, confirmedAt: new Date(), availabilityStatus: 'AVAILABLE', nextVersion: null, requirementSetItem: { code: 'DISABILITY_EVIDENCE' }, ...overrides });
    await expect(useCase.execute('request-1', 'doc-1', 'admin-1', { decision: 'APPROVED', evidenceTypeCode: evidenceTypes[0], justification: 'Revisada.' } as any)).rejects.toThrow(ConflictException);
  });

  it('requires administrator authorization and a safe justification', async () => {
    tx.userRole.findFirst.mockResolvedValue(null);
    await expect(useCase.execute('request-1', 'doc-1', 'guardian-1', { decision: 'APPROVED', evidenceTypeCode: evidenceTypes[0], justification: 'Revisada.' } as any)).rejects.toThrow(ForbiddenException);
    await expect(useCase.execute('request-1', 'doc-1', 'admin-1', { decision: 'APPROVED', evidenceTypeCode: evidenceTypes[0], justification: 'https://example.invalid' } as any)).rejects.toThrow();
  });

  it('rejects already classified enrollments and returns a controlled concurrent conflict', async () => {
    tx.enrollmentRequest.findUnique.mockResolvedValueOnce({ status: 'APROBADA', requirementSetId: 'set-1', enrollment: { disabilityPriorityEligible: false } });
    await expect(useCase.execute('request-1', 'doc-1', 'admin-1', { decision: 'APPROVED', evidenceTypeCode: evidenceTypes[0], justification: 'Revisada.' } as any)).rejects.toThrow(ConflictException);
    prisma.$transaction.mockRejectedValueOnce({ code: 'P2034' });
    await expect(useCase.execute('request-1', 'doc-1', 'admin-1', { decision: 'APPROVED', evidenceTypeCode: evidenceTypes[0], justification: 'Revisada.' } as any)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'HISTORICAL_EVIDENCE_CONCURRENT_CHANGE' }) });
  });
});
