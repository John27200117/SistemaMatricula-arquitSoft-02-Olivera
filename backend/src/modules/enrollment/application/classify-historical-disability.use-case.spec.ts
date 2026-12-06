import { jest } from '@jest/globals';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { ClassifyHistoricalDisabilityUseCase } from './classify-historical-disability.use-case.js';

const asyncMock = () => jest.fn<(...args: any[]) => Promise<any>>();

describe('ClassifyHistoricalDisabilityUseCase', () => {
  let useCase: ClassifyHistoricalDisabilityUseCase;
  let tx: any;
  let prisma: any;
  const enrollment = {
    id: 'enrollment-1', requestId: 'request-1', periodId: 'period-2027', disabilityPriorityEligible: null,
    request: { status: 'APROBADA', requirementSetId: 'set-1' },
  };
  const dto = { result: 'CONFIRMED', evidenceDocumentId: 'doc-1', evidenceReviewed: 'Documento vigente revisado.' } as const;

  beforeEach(() => {
    tx = {
      userRole: { findFirst: asyncMock().mockResolvedValue({ userId: 'admin-1' }) },
      $queryRaw: asyncMock().mockResolvedValue([{ id: 'period-2027' }]),
      enrollment: { findUnique: asyncMock().mockResolvedValue(enrollment) },
      enrollmentRequestAssessment: { findFirst: asyncMock().mockResolvedValue(null), create: asyncMock().mockResolvedValue({ id: 'assessment-1', result: 'CONFIRMED' }) },
      requestDocument: { findFirst: asyncMock().mockResolvedValue({ id: 'doc-1', requirementSetItemId: 'item-1', requirementSetId: 'set-1', evidenceTypeCode: null, requirementSetItem: { code: 'DISABILITY_EVIDENCE' }, confirmedAt: new Date(), availabilityStatus: 'AVAILABLE', nextVersion: null, historicalEvidenceReviews: [{ decision: 'APPROVED', evidenceTypeCode: 'CONADIS_DISABILITY_CARD' }] }) },
      historicalRequirementEvidenceCompatibility: { findUnique: asyncMock().mockResolvedValue({ evidenceTypeCode: 'CONADIS_DISABILITY_CARD' }) },
    };
    prisma = { $transaction: jest.fn(async (callback: (client: any) => Promise<unknown>) => callback(tx)) };
    useCase = new ClassifyHistoricalDisabilityUseCase(prisma as any);
  });

  it('accepts current historical evidence after an approved review with an exact compatible alternative', async () => {
    await expect(useCase.execute('enrollment-1', 'admin-1', dto as any)).resolves.toMatchObject({
      enrollmentId: 'enrollment-1', disabilityPriorityEligible: true,
    });
    expect(tx.enrollmentRequestAssessment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      assessmentType: 'PRIORITY', criterionCode: 'DISABILITY', classificationScope: 'HISTORICAL_DISABILITY',
      reviewerUserId: 'admin-1', evidenceDocumentId: 'doc-1',
    }) }));
    expect(tx.historicalRequirementEvidenceCompatibility.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { requirementSetItemId_requirementSetId_evidenceTypeCode: {
        requirementSetItemId: 'item-1', requirementSetId: 'set-1', evidenceTypeCode: 'CONADIS_DISABILITY_CARD',
      } },
    }));
  });

  it('allows NOT_CONFIRMED without changing request status or requiring evidence', async () => {
    await useCase.execute('enrollment-1', 'admin-1', { result: 'NOT_CONFIRMED', evidenceReviewed: 'No se acreditó el criterio.' } as any);
    expect(tx.requestDocument.findFirst).not.toHaveBeenCalled();
    expect(tx.enrollmentRequestAssessment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ evidenceDocumentId: null }) }));
  });

  it('rejects a missing, unavailable, superseded, or unapproved document for CONFIRMED', async () => {
    tx.requestDocument.findFirst.mockResolvedValue(null);
    await expect(useCase.execute('enrollment-1', 'admin-1', dto as any)).rejects.toThrow(ConflictException);
    tx.requestDocument.findFirst.mockResolvedValue({ id: 'doc-1', requirementSetItemId: 'item-1', requirementSetId: 'set-1', evidenceTypeCode: null, requirementSetItem: { code: 'DISABILITY_EVIDENCE' }, confirmedAt: null, availabilityStatus: 'UNKNOWN', nextVersion: null, historicalEvidenceReviews: [] });
    await expect(useCase.execute('enrollment-1', 'admin-1', dto as any)).rejects.toThrow(ConflictException);
    expect(tx.enrollmentRequestAssessment.create).not.toHaveBeenCalled();
  });

  it('requires a separate approved historical evidence review and exact compatibility before classification', async () => {
    tx.requestDocument.findFirst.mockResolvedValue({ id: 'doc-1', requirementSetItemId: 'item-1', requirementSetId: 'set-1', evidenceTypeCode: null, requirementSetItem: { code: 'DISABILITY_EVIDENCE' }, confirmedAt: new Date(), availabilityStatus: 'AVAILABLE', nextVersion: null, historicalEvidenceReviews: [] });
    await expect(useCase.execute('enrollment-1', 'admin-1', dto as any)).rejects.toThrow(ConflictException);
    expect(tx.enrollmentRequestAssessment.create).not.toHaveBeenCalled();
    tx.requestDocument.findFirst.mockResolvedValue({ id: 'doc-1', requirementSetItemId: 'item-1', requirementSetId: 'set-1', evidenceTypeCode: null, requirementSetItem: { code: 'DISABILITY_EVIDENCE' }, confirmedAt: new Date(), availabilityStatus: 'AVAILABLE', nextVersion: null, historicalEvidenceReviews: [{ decision: 'APPROVED', evidenceTypeCode: 'UNAUTHORIZED' }] });
    tx.historicalRequirementEvidenceCompatibility.findUnique.mockResolvedValue(null);
    await expect(useCase.execute('enrollment-1', 'admin-1', dto as any)).rejects.toThrow(ConflictException);
    expect(tx.enrollmentRequestAssessment.create).not.toHaveBeenCalled();
  });

  it('rejects evidence when the latest historical review is OBSERVED, even if an earlier review was APPROVED', async () => {
    tx.requestDocument.findFirst.mockResolvedValue({
      id: 'doc-1', requirementSetItemId: 'item-1', requirementSetId: 'set-1', evidenceTypeCode: null,
      requirementSetItem: { code: 'DISABILITY_EVIDENCE' }, confirmedAt: new Date(), availabilityStatus: 'AVAILABLE',
      nextVersion: null, historicalEvidenceReviews: [{ decision: 'OBSERVED', evidenceTypeCode: 'CONADIS_DISABILITY_CARD' }],
    });
    await expect(useCase.execute('enrollment-1', 'admin-1', dto as any)).rejects.toThrow(ConflictException);
    expect(tx.historicalRequirementEvidenceCompatibility.findUnique).not.toHaveBeenCalled();
    expect(tx.enrollmentRequestAssessment.create).not.toHaveBeenCalled();
  });

  it('rejects an APPROVED alternative that is not compatible with the exact historical requirement set', async () => {
    tx.requestDocument.findFirst.mockResolvedValue({
      id: 'doc-1', requirementSetItemId: 'item-1', requirementSetId: 'set-1', evidenceTypeCode: null,
      requirementSetItem: { code: 'DISABILITY_EVIDENCE' }, confirmedAt: new Date(), availabilityStatus: 'AVAILABLE',
      nextVersion: null, historicalEvidenceReviews: [{ decision: 'APPROVED', evidenceTypeCode: 'AUTHORIZED_HEALTH_CERTIFICATE' }],
    });
    tx.historicalRequirementEvidenceCompatibility.findUnique.mockResolvedValue(null);
    await expect(useCase.execute('enrollment-1', 'admin-1', dto as any)).rejects.toThrow(ConflictException);
    expect(tx.enrollmentRequestAssessment.create).not.toHaveBeenCalled();
  });

  it('does not accept a complementary document without a requirement association', async () => {
    tx.requestDocument.findFirst.mockResolvedValue({ id: 'doc-1', requirementSetItemId: null, requirementSetItem: null, confirmedAt: new Date(), availabilityStatus: 'AVAILABLE', nextVersion: null, reviews: [{ decision: 'APPROVED' }] });
    await expect(useCase.execute('enrollment-1', 'admin-1', dto as any)).rejects.toThrow(ConflictException);
    expect(tx.enrollmentRequestAssessment.create).not.toHaveBeenCalled();
  });

  it('rejects an approved non-disability requirement document', async () => {
    tx.requestDocument.findFirst.mockResolvedValue({ id: 'doc-1', requirementSetItemId: 'item-1', requirementSetItem: { code: 'BIRTH_CERTIFICATE' }, confirmedAt: new Date(), availabilityStatus: 'AVAILABLE', nextVersion: null, reviews: [{ decision: 'APPROVED' }] });
    await expect(useCase.execute('enrollment-1', 'admin-1', dto as any)).rejects.toThrow(ConflictException);
    expect(tx.enrollmentRequestAssessment.create).not.toHaveBeenCalled();
  });

  it('rejects a user without the internal administrator role', async () => {
    tx.userRole.findFirst.mockResolvedValue(null);
    await expect(useCase.execute('enrollment-1', 'user-1', dto as any)).rejects.toThrow(ForbiddenException);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('rejects a second classification and already classified enrollments', async () => {
    tx.enrollmentRequestAssessment.findFirst.mockResolvedValue({ id: 'prior' });
    await expect(useCase.execute('enrollment-1', 'admin-1', dto as any)).rejects.toThrow(ConflictException);
    tx.enrollmentRequestAssessment.findFirst.mockResolvedValue(null);
    tx.enrollment.findUnique.mockResolvedValue({ ...enrollment, disabilityPriorityEligible: false });
    await expect(useCase.execute('enrollment-1', 'admin-1', dto as any)).rejects.toThrow(ConflictException);
    expect(tx.enrollmentRequestAssessment.create).not.toHaveBeenCalled();
  });

  it('maps a database uniqueness race to a controlled conflict', async () => {
    prisma.$transaction.mockRejectedValue({ code: 'P2002' });
    await expect(useCase.execute('enrollment-1', 'admin-1', dto as any)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'HISTORICAL_DISABILITY_CONCURRENT_CHANGE' }),
    });
  });

  it('rejects incomplete evidence notes and evidence supplied for NOT_CONFIRMED', async () => {
    await expect(useCase.execute('enrollment-1', 'admin-1', { ...dto, evidenceReviewed: 'https://private.invalid' } as any)).rejects.toThrow();
    await expect(useCase.execute('enrollment-1', 'admin-1', { result: 'NOT_CONFIRMED', evidenceDocumentId: 'doc-1', evidenceReviewed: 'Reviewed.' } as any)).rejects.toThrow();
  });
});
