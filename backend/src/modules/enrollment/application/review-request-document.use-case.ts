import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import type { ReviewRequestDocumentDto } from '../presentation/dto/review-request-document.dto.js';

@Injectable()
export class ReviewRequestDocumentUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(requestId: string, documentId: string, reviewerUserId: string, input: ReviewRequestDocumentDto) {
    const document = await this.prisma.requestDocument.findFirst({
      where: { id: documentId, requestId },
      select: {
        id: true,
        confirmedAt: true,
        availabilityStatus: true,
        evidenceTypeCode: true,
        requirementSetItem: { select: { code: true, disabilityEvidenceTypes: { select: { evidenceTypeCode: true } } } },
        request: { select: { status: true } },
      },
    });
    if (!document) throw new NotFoundException('El documento no existe en esta solicitud.');
    if (!document.confirmedAt || document.availabilityStatus !== 'AVAILABLE') {
      throw new ConflictException('Solo se puede revisar un archivo confirmado y disponible.');
    }
    if (['APROBADA', 'RECHAZADA'].includes(document.request.status)) {
      throw new ConflictException('No se puede revisar documentación de una solicitud finalizada.');
    }

    const isDisabilityEvidence = document.requirementSetItem?.code === 'DISABILITY_EVIDENCE';
    if (isDisabilityEvidence) {
      const verifiedType = input.verifiedEvidenceTypeCode;
      if (!verifiedType || verifiedType !== document.evidenceTypeCode
        || !document.requirementSetItem?.disabilityEvidenceTypes.some((type) => type.evidenceTypeCode === verifiedType)) {
        throw new ConflictException({ code: 'DISABILITY_EVIDENCE_TYPE_NOT_AUTHORIZED', message: 'La alternativa verificada debe coincidir con la declarada y estar autorizada para esta versión del requisito.' });
      }
    } else if (input.verifiedEvidenceTypeCode) {
      throw new ConflictException({ code: 'DISABILITY_EVIDENCE_TYPE_NOT_ALLOWED', message: 'No se admite una alternativa de discapacidad para este requisito.' });
    }

    return this.prisma.requestDocumentReview.create({
      data: {
        requestDocumentId: document.id,
        reviewerUserId,
        decision: input.decision,
        verifiedEvidenceTypeCode: input.verifiedEvidenceTypeCode ?? null,
        comment: input.comment?.trim() || null,
      },
      select: { id: true, requestDocumentId: true, reviewerUserId: true, decision: true, comment: true, createdAt: true },
    });
  }
}
