import { jest } from '@jest/globals';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { CreateEnrollmentRequestAssessmentUseCase } from './create-enrollment-request-assessment.use-case.js';

describe('CreateEnrollmentRequestAssessmentUseCase', () => {
  let useCase: CreateEnrollmentRequestAssessmentUseCase;
  let tx: any;

  beforeEach(() => {
    tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'request-1' }] as never),
      enrollmentRequest: { findUnique: jest.fn().mockResolvedValue({ id: 'request-1', requestKind: 'NEW_STUDENT', requirementSetId: 'set-1', status: 'EN_REVISION' } as never) },
      requirementSetItem: { findFirst: jest.fn().mockResolvedValue({ id: 'foreign-item', code: 'FOREIGN_DOCUMENTS', applicabilityMode: 'ADMIN_REVIEW', verificationMode: 'DOCUMENT_SET_COMPLETE' } as never) },
      requestDocument: { findFirst: jest.fn().mockResolvedValue({
        id: 'evidence-1', requirementSetItemId: 'foreign-item', confirmedAt: new Date(), availabilityStatus: 'AVAILABLE',
        nextVersion: null, reviews: [{ decision: 'APPROVED' }],
      } as never) },
      enrollmentRequestAssessment: { create: jest.fn().mockImplementation(async ({ data }: { data: unknown }) => data) },
    };
    const prisma = { $transaction: jest.fn(async (callback: (client: any) => Promise<unknown>) => callback(tx)) };
    useCase = new CreateEnrollmentRequestAssessmentUseCase(prisma as any);
  });

  const evidenceReviewed = 'Se comparó la evidencia presentada con el expediente.';

  it('records foreign identity and age as separate assessments with their own evidence documents', async () => {
    const identity = await useCase.execute('request-1', 'admin-1', {
      assessmentType: 'REQUIREMENT_COMPLETENESS', criterionCode: 'FOREIGN_IDENTITY', result: 'COMPLETE',
      requirementSetItemId: 'foreign-item', evidenceDocumentId: 'identity-doc', evidenceReviewed,
    } as any);
    tx.requestDocument.findFirst.mockResolvedValue({
      id: 'age-doc', requirementSetItemId: 'foreign-item', confirmedAt: new Date(), availabilityStatus: 'AVAILABLE',
      nextVersion: null, reviews: [{ decision: 'APPROVED' }],
    });
    const age = await useCase.execute('request-1', 'admin-1', {
      assessmentType: 'REQUIREMENT_COMPLETENESS', criterionCode: 'FOREIGN_AGE', result: 'COMPLETE',
      requirementSetItemId: 'foreign-item', evidenceDocumentId: 'age-doc', evidenceReviewed,
    } as any);

    expect(identity).toMatchObject({ criterionCode: 'FOREIGN_IDENTITY', evidenceDocumentId: 'identity-doc', reviewerUserId: 'admin-1' });
    expect(age).toMatchObject({ criterionCode: 'FOREIGN_AGE', evidenceDocumentId: 'age-doc', reviewerUserId: 'admin-1' });
    expect(tx.requestDocument.findFirst).toHaveBeenCalledTimes(2);
  });

  it('does not let identity completion imply age completion', async () => {
    const oneCriterion = { assessmentType: 'REQUIREMENT_COMPLETENESS', criterionCode: 'FOREIGN_IDENTITY', result: 'COMPLETE', requirementSetItemId: 'foreign-item', evidenceDocumentId: 'identity-doc', evidenceReviewed };
    await useCase.execute('request-1', 'admin-1', oneCriterion as any);
    expect(tx.enrollmentRequestAssessment.create).toHaveBeenCalledTimes(1);
    expect(tx.enrollmentRequestAssessment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ criterionCode: 'FOREIGN_IDENTITY' }) }));
  });

  it('requires a specific, current approved document for each COMPLETE foreign criterion', async () => {
    await expect(useCase.execute('request-1', 'admin-1', {
      assessmentType: 'REQUIREMENT_COMPLETENESS', criterionCode: 'FOREIGN_AGE', result: 'COMPLETE',
      requirementSetItemId: 'foreign-item', evidenceReviewed,
    } as any)).rejects.toThrow(BadRequestException);

    tx.requestDocument.findFirst.mockResolvedValue({
      id: 'evidence-1', requirementSetItemId: 'foreign-item', confirmedAt: null, availabilityStatus: 'UNKNOWN',
      nextVersion: { id: 'newer' }, reviews: [{ decision: 'OBSERVED' }],
    });
    await expect(useCase.execute('request-1', 'admin-1', {
      assessmentType: 'REQUIREMENT_COMPLETENESS', criterionCode: 'FOREIGN_IDENTITY', result: 'COMPLETE',
      requirementSetItemId: 'foreign-item', evidenceDocumentId: 'evidence-1', evidenceReviewed,
    } as any)).rejects.toThrow(ConflictException);
    expect(tx.enrollmentRequestAssessment.create).not.toHaveBeenCalled();
  });

  it('requires a configured FOREIGN_DOCUMENTS item and rejects URL-like evidence notes', async () => {
    tx.requirementSetItem.findFirst.mockResolvedValue({ ...awaitItem(), code: 'OTHER' });
    await expect(useCase.execute('request-1', 'admin-1', {
      assessmentType: 'REQUIREMENT_COMPLETENESS', criterionCode: 'FOREIGN_AGE', result: 'COMPLETE',
      requirementSetItemId: 'foreign-item', evidenceDocumentId: 'evidence-1', evidenceReviewed,
    } as any)).rejects.toThrow(BadRequestException);
    await expect(useCase.execute('request-1', 'admin-1', {
      assessmentType: 'REQUIREMENT_COMPLETENESS', criterionCode: 'FOREIGN_AGE', result: 'COMPLETE',
      requirementSetItemId: 'foreign-item', evidenceDocumentId: 'evidence-1', evidenceReviewed: 'https://example.invalid/private',
    } as any)).rejects.toThrow(BadRequestException);
  });

  it('does not append ordinary evaluations to an already approved historical request', async () => {
    tx.enrollmentRequest.findUnique.mockResolvedValue({
      id: 'request-1', requestKind: 'RATIFICATION', requirementSetId: 'set-1', status: 'APROBADA',
    });
    await expect(useCase.execute('request-1', 'admin-1', {
      assessmentType: 'PRIORITY', criterionCode: 'DISABILITY', result: 'NOT_CONFIRMED', evidenceReviewed,
    } as any)).rejects.toThrow(ConflictException);
    expect(tx.enrollmentRequestAssessment.create).not.toHaveBeenCalled();
  });

});

function awaitItem() {
  return { id: 'foreign-item', applicabilityMode: 'ADMIN_REVIEW', verificationMode: 'DOCUMENT_SET_COMPLETE' };
}
