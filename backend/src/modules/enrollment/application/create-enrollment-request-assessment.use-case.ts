import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import type { CreateEnrollmentRequestAssessmentDto } from '../presentation/dto/create-enrollment-request-assessment.dto.js';

const PRIORITY_CODES = ['DISABILITY', 'SIBLING_CONTINUES_2027', 'PASITOS_DE_JESUS', 'RESIDENCE_NEARBY_DNI'];
const TRANSFER_CODES = ['PREVIOUS_GRADE_APPROVED', 'NO_COURSES_PENDING'];
const FOREIGN_DOCUMENT_CRITERIA = ['FOREIGN_IDENTITY', 'FOREIGN_AGE'];

@Injectable()
export class CreateEnrollmentRequestAssessmentUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(requestId: string, reviewerUserId: string, dto: CreateEnrollmentRequestAssessmentDto) {
    if (!dto.evidenceReviewed.trim() || /(?:https?:\/\/|\bwww\.)/i.test(dto.evidenceReviewed)) {
      throw new BadRequestException({ code: 'ASSESSMENT_EVIDENCE_INVALID', message: 'Registre un resumen breve sin URL ni datos sensibles.' });
    }
    return this.prisma.$transaction(async (tx) => {
      // Serialize assessments against each other and approval of this request.
      const lock = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id"::text AS "id" FROM "ENROLLMENT_REQUEST" WHERE "id" = ${requestId}::uuid FOR UPDATE
      `);
      if (!lock.length) throw new NotFoundException('La solicitud no existe.');
      const request = await tx.enrollmentRequest.findUnique({
        where: { id: requestId },
        select: { id: true, requestKind: true, requirementSetId: true, status: true },
      });
      if (!request) throw new NotFoundException('La solicitud no existe.');
      if (['APROBADA', 'RECHAZADA'].includes(request.status)) {
        throw new ConflictException('No se pueden agregar evaluaciones a una solicitud resuelta.');
      }

      if (dto.assessmentType === 'PRIORITY') {
        const disabilityEvidenceRequired = dto.criterionCode === 'DISABILITY' && dto.result === 'CONFIRMED';
        if (!PRIORITY_CODES.includes(dto.criterionCode) || !['CONFIRMED', 'NOT_CONFIRMED', 'UNVERIFIED'].includes(dto.result)
          || Boolean(dto.requirementSetItemId) !== disabilityEvidenceRequired) {
          throw new BadRequestException({ code: 'ASSESSMENT_COMBINATION_INVALID', message: 'Criterio, resultado o ítem de prioridad incompatibles.' });
        }
      } else if (dto.assessmentType === 'TRANSFER_ELIGIBILITY') {
        if (request.requestKind !== 'TRANSFER') throw new ConflictException('La elegibilidad de traslado solo aplica a solicitudes TRANSFER.');
        if (!TRANSFER_CODES.includes(dto.criterionCode) || !['CONFIRMED', 'NOT_CONFIRMED', 'UNVERIFIED'].includes(dto.result) || dto.requirementSetItemId) {
          throw new BadRequestException({ code: 'ASSESSMENT_COMBINATION_INVALID', message: 'Criterio, resultado o ítem de traslado incompatibles.' });
        }
      } else {
        const validCompletenessCriterion = dto.assessmentType === 'REQUIREMENT_COMPLETENESS'
          && ['EVIDENCE_COMPLETE', ...FOREIGN_DOCUMENT_CRITERIA].includes(dto.criterionCode);
        if (!dto.requirementSetItemId || (dto.assessmentType === 'REQUIREMENT_APPLICABILITY' && dto.criterionCode !== 'ITEM_APPLICABILITY')
          || (dto.assessmentType === 'REQUIREMENT_COMPLETENESS' && !validCompletenessCriterion)) {
          throw new BadRequestException({ code: 'ASSESSMENT_ITEM_REQUIRED', message: 'La evaluación documental requiere un ítem válido del expediente.' });
        }
        const item = await tx.requirementSetItem.findFirst({
          where: { id: dto.requirementSetItemId, requirementSetId: request.requirementSetId },
          select: { id: true, code: true, applicabilityMode: true, verificationMode: true },
        });
        if (!item) throw new BadRequestException('El ítem no pertenece al conjunto de requisitos de la solicitud.');
        if (dto.assessmentType === 'REQUIREMENT_APPLICABILITY') {
          if (item.applicabilityMode !== 'ADMIN_REVIEW' || !['APPLIES', 'NOT_APPLICABLE', 'UNVERIFIED'].includes(dto.result)) {
            throw new BadRequestException('El ítem no admite evaluación de aplicabilidad o el resultado no es válido.');
          }
        } else if (item.verificationMode !== 'DOCUMENT_SET_COMPLETE' || !['COMPLETE', 'INCOMPLETE', 'UNVERIFIED'].includes(dto.result)) {
          throw new BadRequestException('El ítem no requiere validación de conjunto de evidencia o el resultado no es válido.');
        } else if (FOREIGN_DOCUMENT_CRITERIA.includes(dto.criterionCode) && item.code !== 'FOREIGN_DOCUMENTS') {
          throw new BadRequestException('Las verificaciones separadas de identidad y edad requieren un ítem FOREIGN_DOCUMENTS configurado para la solicitud.');
        } else if (dto.criterionCode === 'EVIDENCE_COMPLETE' && item.code === 'FOREIGN_DOCUMENTS') {
          throw new BadRequestException('El ítem FOREIGN_DOCUMENTS requiere evaluaciones separadas de identidad y edad.');
        }
      }

      const foreignDocumentEvidenceRequired = dto.assessmentType === 'REQUIREMENT_COMPLETENESS'
        && FOREIGN_DOCUMENT_CRITERIA.includes(dto.criterionCode) && dto.result === 'COMPLETE';
      if (foreignDocumentEvidenceRequired && !dto.evidenceDocumentId) {
        throw new BadRequestException({ code: 'FOREIGN_DOCUMENT_EVIDENCE_REQUIRED', message: 'Cada confirmación de identidad o edad debe vincular el documento concreto que fue revisado.' });
      }
      if (dto.assessmentType === 'REQUIREMENT_COMPLETENESS' && FOREIGN_DOCUMENT_CRITERIA.includes(dto.criterionCode)
        && dto.result !== 'COMPLETE' && dto.evidenceDocumentId) {
        throw new BadRequestException('Solo una verificación COMPLETE puede vincular evidencia documental.');
      }

      if (dto.evidenceDocumentId) {
        const document = await tx.requestDocument.findFirst({
          where: { id: dto.evidenceDocumentId, requestId, requirementSetId: request.requirementSetId },
          select: {
            id: true, requirementSetItemId: true, evidenceTypeCode: true, confirmedAt: true, availabilityStatus: true,
            nextVersion: { select: { id: true } },
            requirementSetItem: { select: { code: true, disabilityEvidenceTypes: { select: { evidenceTypeCode: true } } } },
            reviews: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1, select: { decision: true, verifiedEvidenceTypeCode: true } },
          },
        });
        if (!document) throw new BadRequestException('El documento de evidencia no pertenece a este expediente.');
        if (dto.assessmentType === 'REQUIREMENT_COMPLETENESS' && FOREIGN_DOCUMENT_CRITERIA.includes(dto.criterionCode)) {
          if (document.requirementSetItemId !== dto.requirementSetItemId || document.confirmedAt === null
            || document.availabilityStatus !== 'AVAILABLE' || document.nextVersion !== null
            || document.reviews[0]?.decision !== 'APPROVED') {
            throw new ConflictException({ code: 'FOREIGN_DOCUMENT_EVIDENCE_NOT_APPROVED', message: 'La evidencia de identidad o edad debe ser la versión vigente, confirmada, disponible y aprobada del mismo expediente.' });
          }
        }
        if (dto.assessmentType === 'PRIORITY' && dto.criterionCode === 'DISABILITY' && dto.result === 'CONFIRMED') {
          const item = document.requirementSetItem;
          const verifiedType = document.reviews[0]?.verifiedEvidenceTypeCode;
          if (item?.code !== 'DISABILITY_EVIDENCE' || document.requirementSetItemId !== dto.requirementSetItemId
            || !document.evidenceTypeCode || verifiedType !== document.evidenceTypeCode
            || !item.disabilityEvidenceTypes.some((type) => type.evidenceTypeCode === document.evidenceTypeCode)
            || document.confirmedAt === null || document.availabilityStatus !== 'AVAILABLE'
            || document.nextVersion !== null || document.reviews[0]?.decision !== 'APPROVED') {
            throw new ConflictException({ code: 'DISABILITY_EVIDENCE_NOT_APPROVED', message: 'La discapacidad solo puede confirmarse con una alternativa autorizada, vigente, disponible y aprobada por el administrador.' });
          }
        }
      } else if (dto.assessmentType === 'PRIORITY' && dto.criterionCode === 'DISABILITY' && dto.result === 'CONFIRMED') {
        throw new BadRequestException('La confirmación de discapacidad requiere vincular la evidencia documental aprobada.');
      }

      return tx.enrollmentRequestAssessment.create({
        data: {
          requestId,
          requirementSetId: request.requirementSetId,
          requirementSetItemId: dto.requirementSetItemId ?? null,
          evidenceDocumentId: dto.evidenceDocumentId ?? null,
          assessmentType: dto.assessmentType,
          criterionCode: dto.criterionCode,
          result: dto.result,
          evidenceReviewed: dto.evidenceReviewed.trim(),
          reviewerUserId,
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }
}
