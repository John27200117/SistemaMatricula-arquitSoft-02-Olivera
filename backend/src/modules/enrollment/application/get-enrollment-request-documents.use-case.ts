import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';

@Injectable()
export class GetEnrollmentRequestDocumentsUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async executeOwn(requestId: string, userId: string) {
    const request = await this.prisma.enrollmentRequest.findFirst({
      where: { id: requestId, submittedByUserId: userId },
      select: { id: true },
    });
    if (!request) throw new NotFoundException('La solicitud no existe.');
    return this.list(requestId, false);
  }

  async executeAdmin(requestId: string) {
    const request = await this.prisma.enrollmentRequest.findUnique({ where: { id: requestId }, select: { id: true } });
    if (!request) throw new NotFoundException('La solicitud no existe.');
    return this.list(requestId, true);
  }

  private async list(requestId: string, includeReviewer: boolean) {
    const documents = await this.prisma.requestDocument.findMany({
      where: { requestId },
      include: {
        reviews: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: {
            id: true, reviewerUserId: true, decision: true, verifiedEvidenceTypeCode: true,
            verifiedEvidenceType: { select: { displayName: true } }, comment: true, createdAt: true,
          },
        },
        nextVersion: { select: { id: true } },
        ...(includeReviewer ? { historicalEvidenceReviews: {
          orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
          select: { id: true, evidenceTypeCode: true, decision: true, justification: true, reviewerUserId: true, createdAt: true },
        } } : {}),
      },
      orderBy: [{ uploadedAt: 'asc' }, { version: 'asc' }],
    });

    return documents.map((document) => ({
      id: document.id,
      requirementSetItemId: document.requirementSetItemId,
      evidenceTypeCode: document.evidenceTypeCode,
      category: document.category,
      version: document.version,
      isCurrentVersion: document.nextVersion === null,
      contentType: document.contentType,
      sizeBytes: document.sizeBytes === null ? null : Number(document.sizeBytes),
      availabilityStatus: document.availabilityStatus,
      availabilityCheckedAt: document.availabilityCheckedAt,
      registeredAt: document.uploadedAt,
      confirmedAt: document.confirmedAt,
      reviewStatus: document.reviews[0]?.decision ?? 'PENDING_REVIEW',
      reviews: document.reviews.map((review) => ({
        ...(includeReviewer ? { reviewerUserId: review.reviewerUserId } : {}),
        ...(includeReviewer ? { verifiedEvidenceTypeCode: review.verifiedEvidenceTypeCode, verifiedEvidenceType: review.verifiedEvidenceType } : {}),
        decision: review.decision,
        comment: review.comment,
        createdAt: review.createdAt,
      })),
      ...(includeReviewer ? { historicalEvidenceReviews: document.historicalEvidenceReviews } : {}),
    }));
  }
}
