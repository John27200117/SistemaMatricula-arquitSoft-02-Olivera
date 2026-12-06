import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import type { ReviewHistoricalDocumentEvidenceDto } from '../presentation/dto/review-historical-document-evidence.dto.js';

@Injectable()
export class ReviewHistoricalDocumentEvidenceUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(requestId: string, documentId: string, reviewerUserId: string, dto: ReviewHistoricalDocumentEvidenceDto) {
    const justification = dto.justification.trim();
    if (!justification || /(?:https?:\/\/|\bwww\.)/i.test(justification)) {
      throw new BadRequestException({ code: 'HISTORICAL_EVIDENCE_JUSTIFICATION_INVALID', message: 'Registre una justificación breve sin enlaces ni datos personales innecesarios.' });
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const admin = await tx.userRole.findFirst({ where: { userId: reviewerUserId, role: { code: 'ADMINISTRADOR' } }, select: { userId: true } });
        if (!admin) throw new ForbiddenException('Se requiere el rol ADMINISTRADOR.');

        const locked = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT p."id"::text AS "id"
          FROM "REQUEST_DOCUMENT" d
          JOIN "ENROLLMENT_REQUEST" r ON r."id" = d."request_id"
          JOIN "ENROLLMENT" e ON e."request_id" = r."id"
          JOIN "ACADEMIC_PERIOD" p ON p."id" = e."period_id"
          WHERE r."id" = ${requestId}::uuid AND d."id" = ${documentId}::uuid
            AND p."academic_year" = 2027
          FOR UPDATE OF p
        `);
        if (!locked.length) throw new NotFoundException('No se encontró un expediente histórico del periodo 2027.');
        await tx.$queryRaw(Prisma.sql`SELECT e."id" FROM "ENROLLMENT" e JOIN "ENROLLMENT_REQUEST" r ON r."id" = e."request_id" WHERE r."id" = ${requestId}::uuid FOR UPDATE OF e`);
        await tx.$queryRaw(Prisma.sql`SELECT r."id" FROM "ENROLLMENT_REQUEST" r WHERE r."id" = ${requestId}::uuid FOR UPDATE`);
        await tx.$queryRaw(Prisma.sql`SELECT d."id" FROM "REQUEST_DOCUMENT" d WHERE d."id" = ${documentId}::uuid FOR UPDATE`);

        const request = await tx.enrollmentRequest.findUnique({
          where: { id: requestId },
          select: { status: true, requirementSetId: true, enrollment: { select: { disabilityPriorityEligible: true } } },
        });
        if (!request || request.status !== 'APROBADA' || !request.enrollment) throw new ConflictException('La revisión histórica requiere una solicitud aprobada con matrícula.');
        if (request.enrollment.disabilityPriorityEligible !== null) throw new ConflictException({ code: 'HISTORICAL_DISABILITY_ALREADY_CLASSIFIED', message: 'La matrícula ya tiene clasificación definitiva; no admite nuevas revisiones históricas.' });

        const document = await tx.requestDocument.findFirst({
          where: { id: documentId, requestId, requirementSetId: request.requirementSetId },
          select: {
            id: true, requestId: true, requirementSetId: true, requirementSetItemId: true,
            evidenceTypeCode: true, confirmedAt: true, availabilityStatus: true,
            nextVersion: { select: { id: true } },
            requirementSetItem: { select: { code: true } },
          },
        });
        if (!document || !document.requirementSetItemId || document.requirementSetItem?.code !== 'DISABILITY_EVIDENCE'
          || document.evidenceTypeCode !== null || !document.confirmedAt || document.availabilityStatus !== 'AVAILABLE'
          || document.nextVersion) {
          throw new ConflictException({ code: 'HISTORICAL_EVIDENCE_DOCUMENT_INVALID', message: 'La revisión requiere un documento histórico vigente, confirmado y disponible asociado a DISABILITY_EVIDENCE.' });
        }

        const compatibility = await tx.historicalRequirementEvidenceCompatibility.findUnique({
          where: { requirementSetItemId_requirementSetId_evidenceTypeCode: {
            requirementSetItemId: document.requirementSetItemId,
            requirementSetId: document.requirementSetId,
            evidenceTypeCode: dto.evidenceTypeCode,
          } },
          select: { evidenceTypeCode: true },
        });
        if (!compatibility) throw new ConflictException({ code: 'HISTORICAL_EVIDENCE_TYPE_NOT_AUTHORIZED', message: 'La alternativa no está autorizada para el requisito y conjunto histórico.' });

        return tx.historicalDocumentEvidenceReview.create({
          data: {
            requestDocumentId: document.id,
            requestId: document.requestId,
            requirementSetId: document.requirementSetId,
            requirementSetItemId: document.requirementSetItemId,
            evidenceTypeCode: dto.evidenceTypeCode,
            decision: dto.decision,
            justification,
            reviewerUserId,
          },
          select: { id: true, requestDocumentId: true, evidenceTypeCode: true, decision: true, justification: true, reviewerUserId: true, createdAt: true },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      const dbError = error as { code?: unknown; meta?: { code?: unknown } };
      const code = dbError.meta?.code ?? dbError.code;
      if (code === 'P2034' || code === '40001') {
        throw new ConflictException({ code: 'HISTORICAL_EVIDENCE_CONCURRENT_CHANGE', message: 'El expediente cambió durante la revisión. Recárguelo e intente nuevamente.' });
      }
      throw error;
    }
  }
}
