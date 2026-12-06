import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import type { ClassifyHistoricalDisabilityDto } from '../presentation/dto/classify-historical-disability.dto.js';

@Injectable()
export class ClassifyHistoricalDisabilityUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(enrollmentId: string, reviewerUserId: string, dto: ClassifyHistoricalDisabilityDto) {
    const evidenceReviewed = dto.evidenceReviewed.trim();
    if (!evidenceReviewed || /(?:https?:\/\/|\bwww\.)/i.test(evidenceReviewed)) {
      throw new BadRequestException({ code: 'ASSESSMENT_EVIDENCE_INVALID', message: 'Registre un resumen breve sin enlaces ni datos personales innecesarios.' });
    }
    if ((dto.result === 'CONFIRMED' && !dto.evidenceDocumentId) || (dto.result === 'NOT_CONFIRMED' && dto.evidenceDocumentId)) {
      throw new BadRequestException({ code: 'HISTORICAL_DISABILITY_EVIDENCE_INVALID', message: 'CONFIRMED requiere un documento; NOT_CONFIRMED no admite evidencia documental.' });
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
      const admin = await tx.userRole.findFirst({ where: { userId: reviewerUserId, role: { code: 'ADMINISTRADOR' } }, select: { userId: true } });
      if (!admin) throw new ForbiddenException('Se requiere el rol ADMINISTRADOR.');

      // Lock order is period -> enrollment -> request, shared with activation.
      const locked = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT p."id"::text AS "id"
        FROM "ACADEMIC_PERIOD" p JOIN "ENROLLMENT" e ON e."period_id" = p."id"
        WHERE e."id" = ${enrollmentId}::uuid AND p."academic_year" = 2027
        FOR UPDATE OF p
      `);
      if (!locked.length) throw new NotFoundException('La matrícula histórica del periodo 2027 no existe.');
      const enrollmentLocks = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id"::text AS "id" FROM "ENROLLMENT" WHERE "id" = ${enrollmentId}::uuid FOR UPDATE
      `);
      if (!enrollmentLocks.length) throw new NotFoundException('La matrícula no existe.');
      const enrollment = await tx.enrollment.findUnique({
        where: { id: enrollmentId },
        select: {
          id: true, requestId: true, periodId: true, disabilityPriorityEligible: true,
          request: { select: { status: true, requirementSetId: true } },
        },
      });
      if (!enrollment || enrollment.request.status !== 'APROBADA') throw new ConflictException('Solo se clasifican matrículas aprobadas.');
      if (enrollment.disabilityPriorityEligible !== null) throw new ConflictException({ code: 'HISTORICAL_DISABILITY_ALREADY_CLASSIFIED', message: 'La matrícula ya tiene una clasificación definitiva.' });
      const prior = await tx.enrollmentRequestAssessment.findFirst({
        where: { requestId: enrollment.requestId, classificationScope: 'HISTORICAL_DISABILITY' }, select: { id: true },
      });
      if (prior) throw new ConflictException({ code: 'HISTORICAL_DISABILITY_ALREADY_CLASSIFIED', message: 'Ya existe una evaluación histórica definitiva.' });

      if (dto.result === 'CONFIRMED') {
        const evidence = await tx.requestDocument.findFirst({
          where: { id: dto.evidenceDocumentId, requestId: enrollment.requestId, requirementSetId: enrollment.request.requirementSetId },
          select: {
            id: true, requirementSetItemId: true, requirementSetId: true, evidenceTypeCode: true,
            confirmedAt: true, availabilityStatus: true, nextVersion: { select: { id: true } },
            requirementSetItem: { select: { code: true } },
            historicalEvidenceReviews: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1, select: { decision: true, evidenceTypeCode: true } },
          },
        });
        if (!evidence || evidence.requirementSetItemId === null || evidence.requirementSetItem?.code !== 'DISABILITY_EVIDENCE'
          || evidence.confirmedAt === null || evidence.availabilityStatus !== 'AVAILABLE'
          || evidence.evidenceTypeCode !== null || evidence.nextVersion !== null
          || evidence.historicalEvidenceReviews[0]?.decision !== 'APPROVED') {
          throw new ConflictException({ code: 'HISTORICAL_DISABILITY_EVIDENCE_NOT_APPROVED', message: 'La confirmación requiere una revisión histórica APPROVED de un documento vigente, confirmado y disponible.' });
        }
        const verifiedType = evidence.historicalEvidenceReviews[0]?.evidenceTypeCode;
        const compatibleEvidence = verifiedType ? await tx.historicalRequirementEvidenceCompatibility.findUnique({
          where: { requirementSetItemId_requirementSetId_evidenceTypeCode: {
            requirementSetItemId: evidence.requirementSetItemId,
            requirementSetId: evidence.requirementSetId,
            evidenceTypeCode: verifiedType,
          } },
          select: { evidenceTypeCode: true },
        }) : null;
        if (!compatibleEvidence) {
          throw new ConflictException({ code: 'HISTORICAL_DISABILITY_EVIDENCE_NOT_APPROVED', message: 'La alternativa comprobada no está autorizada para este requisito histórico.' });
        }
      }

      const assessment = await tx.enrollmentRequestAssessment.create({
        data: {
          requestId: enrollment.requestId,
          requirementSetId: enrollment.request.requirementSetId,
          assessmentType: 'PRIORITY', criterionCode: 'DISABILITY', result: dto.result,
          classificationScope: 'HISTORICAL_DISABILITY', evidenceDocumentId: dto.evidenceDocumentId ?? null,
          requirementSetItemId: null, evidenceReviewed, reviewerUserId,
        },
        select: { id: true, requestId: true, assessmentType: true, criterionCode: true, result: true, evidenceDocumentId: true, reviewerUserId: true, createdAt: true },
      });
      return { enrollmentId: enrollment.id, disabilityPriorityEligible: dto.result === 'CONFIRMED', assessment };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      const dbError = error as { code?: unknown; meta?: { code?: unknown } };
      const code = dbError.meta?.code ?? dbError.code;
      if (code === 'P2002' || code === 'P2034' || code === '23505' || code === '40001') {
        throw new ConflictException({ code: 'HISTORICAL_DISABILITY_CONCURRENT_CHANGE', message: 'La matrícula se clasificó o cambió concurrentemente. Recargue el expediente.' });
      }
      throw error;
    }
  }
}
