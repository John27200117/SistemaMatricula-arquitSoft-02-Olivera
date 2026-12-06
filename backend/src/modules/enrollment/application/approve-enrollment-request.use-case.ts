import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import type { ApproveEnrollmentRequestDto } from '../presentation/dto/approve-enrollment-request.dto.js';

interface ApproveEnrollmentRequestInput { actorUserId: string }
interface IdentityDocument { documentType: string; documentNumber: string }
interface PendingRequirement { requirementSetItemId: string; name: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeIdentityPart(value: string): string {
  return value.replace(/^ +| +$/g, '').toUpperCase();
}

function identityKey(documentType: string, documentNumber: string): string {
  return JSON.stringify([normalizeIdentityPart(documentType), normalizeIdentityPart(documentNumber)]);
}

function optionalString(data: Record<string, unknown>, field: string): string | null {
  const value = data[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new ConflictException(`El campo ${field} de los datos provisionales no tiene un formato válido.`);
  return value;
}

function declaredIdentity(data: Record<string, unknown>, approval: ApproveEnrollmentRequestDto): IdentityDocument {
  const requestedType = approval.documentType;
  const requestedNumber = approval.documentNumber;
  if (!requestedType?.trim() || !requestedNumber?.trim()) {
    throw new BadRequestException('Debe seleccionar el tipo y número del documento definitivo.');
  }
  const candidates: IdentityDocument[] = [];
  if (typeof data.documentType === 'string' && typeof data.documentNumber === 'string') {
    candidates.push({ documentType: data.documentType, documentNumber: data.documentNumber });
  }
  if (Array.isArray(data.identityDocuments)) {
    for (const candidate of data.identityDocuments) {
      if (!isRecord(candidate)) continue;
      if (typeof candidate.documentType === 'string' && typeof candidate.documentNumber === 'string') {
        candidates.push({ documentType: candidate.documentType, documentNumber: candidate.documentNumber });
      }
    }
  }
  const selected = candidates.find((candidate) => identityKey(candidate.documentType, candidate.documentNumber) === identityKey(requestedType, requestedNumber));
  if (!selected) throw new BadRequestException('El documento seleccionado no está declarado por el postulante.');
  return { documentType: normalizeIdentityPart(selected.documentType), documentNumber: normalizeIdentityPart(selected.documentNumber) };
}

@Injectable()
export class ApproveEnrollmentRequestUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(requestId: string, input: ApproveEnrollmentRequestInput, approval: ApproveEnrollmentRequestDto = {}) {
    try {
      return await this.prisma.$transaction(async (tx) => {
      // Lock order is period -> request. Classification and policy activation
      // use the same period lock, preventing an approval from observing the
      // disabled policy while activation checks its enrollment snapshot.
      const periodLock = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT p."id"::text AS "id"
        FROM "ACADEMIC_PERIOD" p
        JOIN "ENROLLMENT_REQUEST" r ON r."period_id" = p."id"
        WHERE r."id" = ${requestId}::uuid
        FOR UPDATE OF p
      `);
      if (!periodLock.length) throw new NotFoundException('La solicitud no existe.');
      const locked = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id"::text AS "id" FROM "ENROLLMENT_REQUEST" WHERE "id" = ${requestId}::uuid FOR UPDATE
      `);
      if (!locked.length) throw new NotFoundException('La solicitud no existe.');

      const request = await tx.enrollmentRequest.findUnique({
        where: { id: requestId },
        select: {
          id: true, requestKind: true, studentId: true, submittedByUserId: true,
          periodId: true, vacancyId: true, gradeId: true, requirementSetId: true, status: true,
        },
      });
      if (!request) throw new NotFoundException('La solicitud no existe.');
      if (request.status !== 'EN_REVISION') throw new ConflictException('Solo se pueden aprobar solicitudes en estado EN_REVISION.');

      const isNewStudent = request.requestKind === 'NEW_STUDENT';
      const isTransfer = request.requestKind === 'TRANSFER';
      const isRatificationOrLegacy = request.requestKind === 'RATIFICATION' || request.requestKind === null;
      if (!isNewStudent && !isTransfer && !isRatificationOrLegacy) {
        throw new ConflictException('La modalidad de la solicitud no se puede aprobar mediante este flujo.');
      }
      if (isRatificationOrLegacy && request.studentId === null) {
        throw new ConflictException('No se puede aprobar una solicitud sin un estudiante vinculado.');
      }
      if ((isNewStudent || isTransfer) && request.studentId !== null) {
        throw new ConflictException('La solicitud de estudiante nuevo o traslado ya tiene un estudiante vinculado.');
      }

      const requirementSet = await tx.requirementSet.findUnique({
        where: { id: request.requirementSetId },
        select: {
          id: true, academicPeriodId: true, status: true,
          enrollmentType: { select: { code: true } },
          items: { select: { id: true, code: true, name: true, isRequired: true, applicabilityMode: true, verificationMode: true } },
        },
      });
      if (!requirementSet || requirementSet.status !== 'PUBLISHED' || requirementSet.academicPeriodId !== request.periodId) {
        throw new ConflictException('El conjunto de requisitos asociado no existe o no está publicado para el periodo de la solicitud.');
      }
      const assessments = await tx.enrollmentRequestAssessment.findMany({
        where: { requestId: request.id },
        orderBy: { assessmentSequence: 'asc' },
        select: { assessmentType: true, criterionCode: true, result: true, requirementSetItemId: true, evidenceDocumentId: true, assessmentSequence: true },
      });
      const latestAssessment = (type: string, criterion: string, itemId?: string) => assessments
        .filter((a: any) => a.assessmentType === type && a.criterionCode === criterion && (itemId === undefined || a.requirementSetItemId === itemId))
        .at(-1);

      if (isTransfer) {
        const previousGrade = latestAssessment('TRANSFER_ELIGIBILITY', 'PREVIOUS_GRADE_APPROVED');
        const noPendingCourses = latestAssessment('TRANSFER_ELIGIBILITY', 'NO_COURSES_PENDING');
        if (previousGrade?.result !== 'CONFIRMED' || noPendingCourses?.result !== 'CONFIRMED') {
          throw new ConflictException({
            code: 'TRANSFER_ELIGIBILITY_INCOMPLETE',
            message: 'El traslado requiere confirmar la aprobación del grado anterior y que no existan cursos pendientes.',
            pendingCriteria: [
              ...(previousGrade?.result === 'CONFIRMED' ? [] : ['PREVIOUS_GRADE_APPROVED']),
              ...(noPendingCourses?.result === 'CONFIRMED' ? [] : ['NO_COURSES_PENDING']),
            ],
          });
        }
      }

      const applicableItems: any[] = [];
      const pendingRequirements: PendingRequirement[] = [];
      for (const item of requirementSet.items) {
        if ((item.applicabilityMode ?? 'ALWAYS') === 'ALWAYS') {
          if (item.isRequired !== false) applicableItems.push(item);
          continue;
        }
        const applicability = latestAssessment('REQUIREMENT_APPLICABILITY', 'ITEM_APPLICABILITY', item.id);
        if (applicability?.result === 'APPLIES') applicableItems.push(item);
        else if (applicability?.result !== 'NOT_APPLICABLE') pendingRequirements.push({ requirementSetItemId: item.id, name: item.name });
      }

      const documentItems = applicableItems.filter((item) => (item.verificationMode ?? 'DOCUMENT_APPROVAL') === 'DOCUMENT_APPROVAL');
      const foreignDocumentsItem = requirementSet.items.find((item: any) => item.code === 'FOREIGN_DOCUMENTS');
      const disabilityAssessment = latestAssessment('PRIORITY', 'DISABILITY');
      const disabilityItem = disabilityAssessment?.result === 'CONFIRMED'
        ? requirementSet.items.find((item: any) => item.id === disabilityAssessment.requirementSetItemId && item.code === 'DISABILITY_EVIDENCE')
        : undefined;
      const evidenceItemIds = [...new Set([
        ...documentItems.map((item) => item.id),
        ...(foreignDocumentsItem ? [foreignDocumentsItem.id] : []),
        ...(disabilityItem ? [disabilityItem.id] : []),
      ])];
      const documents = evidenceItemIds.length ? await tx.requestDocument.findMany({
        where: {
          requestId: request.id,
          requirementSetId: requirementSet.id,
          requirementSetItemId: { in: evidenceItemIds },
          nextVersion: { is: null },
          confirmedAt: { not: null },
          availabilityStatus: 'AVAILABLE',
        },
        select: {
          id: true, requirementSetItemId: true, evidenceTypeCode: true,
          requirementSetItem: { select: { code: true, disabilityEvidenceTypes: { select: { evidenceTypeCode: true } } } },
          reviews: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1, select: { decision: true, verifiedEvidenceTypeCode: true } },
        },
      }) : [];
      const approvedDocumentsByItem = new Map<string, any[]>();
      for (const document of documents) {
        if (document.reviews[0]?.decision !== 'APPROVED' || !document.requirementSetItemId) continue;
        if (document.requirementSetItem?.code === 'DISABILITY_EVIDENCE'
          && (!document.evidenceTypeCode
            || document.reviews[0]?.verifiedEvidenceTypeCode !== document.evidenceTypeCode
            || !document.requirementSetItem.disabilityEvidenceTypes.some((type: any) => type.evidenceTypeCode === document.evidenceTypeCode))) continue;
        const list = approvedDocumentsByItem.get(document.requirementSetItemId) ?? [];
        list.push(document);
        approvedDocumentsByItem.set(document.requirementSetItemId, list);
      }

      for (const item of documentItems) {
        if (!approvedDocumentsByItem.has(item.id)) pendingRequirements.push({ requirementSetItemId: item.id, name: item.name });
      }
      for (const item of applicableItems.filter((entry) => entry.verificationMode === 'DOCUMENT_SET_COMPLETE')) {
        if (item.code === 'FOREIGN_DOCUMENTS') {
          for (const criterion of ['FOREIGN_IDENTITY', 'FOREIGN_AGE']) {
            const check = latestAssessment('REQUIREMENT_COMPLETENESS', criterion, item.id);
            const evidenceDoc = check?.evidenceDocumentId
              ? documents.find((doc: any) => doc.id === check.evidenceDocumentId && doc.requirementSetItemId === item.id && doc.reviews[0]?.decision === 'APPROVED')
              : undefined;
            if (check?.result !== 'COMPLETE' || !evidenceDoc) {
              pendingRequirements.push({ requirementSetItemId: item.id, name: `${item.name}: ${criterion === 'FOREIGN_IDENTITY' ? 'identidad' : 'edad'}` });
            }
          }
        } else {
          const completeness = latestAssessment('REQUIREMENT_COMPLETENESS', 'EVIDENCE_COMPLETE', item.id);
          if (completeness?.result !== 'COMPLETE') pendingRequirements.push({ requirementSetItemId: item.id, name: item.name });
        }
      }
      if (disabilityAssessment?.result === 'CONFIRMED') {
        const document = disabilityItem && disabilityAssessment.evidenceDocumentId
          ? documents.find((candidate: any) => candidate.id === disabilityAssessment.evidenceDocumentId
            && candidate.requirementSetItemId === disabilityItem.id && candidate.reviews[0]?.decision === 'APPROVED')
          : undefined;
        if (!document) {
          pendingRequirements.push({
            requirementSetItemId: disabilityItem?.id ?? disabilityAssessment.requirementSetItemId ?? 'DISABILITY_EVIDENCE',
            name: disabilityItem?.name ?? 'Evidencia de discapacidad vigente y aprobada',
          });
        }
      }
      if (pendingRequirements.length) {
        throw new ConflictException({
          code: 'REQUIRED_DOCUMENTS_INCOMPLETE',
          message: 'La solicitud no cumple todos los requisitos documentales aplicables.',
          pendingRequirements,
        });
      }

      const allocation = await this.prepareAllocation(tx, request, approval, assessments);

      if (isNewStudent || isTransfer) {
        const originData = await tx.enrollmentRequestApplicant.findUnique({ where: { requestId: request.id }, select: { submittedData: true } });
        if (!originData || !isRecord(originData.submittedData)) throw new ConflictException('La solicitud no contiene datos provisionales válidos del postulante.');
        const document = declaredIdentity(originData.submittedData, approval);
        await this.validateFirstGradeAge(tx, request.periodId, request.gradeId, originData.submittedData);
        const identityLock = await tx.$queryRaw<Array<{ locked: number }>>(Prisma.sql`
          WITH lock_acquired AS MATERIALIZED (
            SELECT pg_advisory_xact_lock(hashtextextended(
              jsonb_build_array(upper(btrim(${document.documentType})), upper(btrim(${document.documentNumber})))::text, 0
            ))
          ) SELECT 1::integer AS locked FROM lock_acquired
        `);
        if (identityLock.length !== 1) throw new Error('No se pudo adquirir el bloqueo de identidad.');
        const duplicate = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT "id"::text AS "id" FROM "STUDENT"
          WHERE upper(btrim("document_type")) = upper(btrim(${document.documentType}))
            AND upper(btrim("document_number")) = upper(btrim(${document.documentNumber})) LIMIT 1
        `);
        if (duplicate.length) throw new ConflictException({ code: 'STUDENT_IDENTITY_DUPLICATE', message: 'Ya existe un estudiante con ese tipo y número de documento.' });

        const data = originData.submittedData;
        const studentData = {
          givenNames: optionalString(data, 'givenNames'), paternalSurname: optionalString(data, 'paternalSurname'),
          maternalSurname: optionalString(data, 'maternalSurname'), documentType: document.documentType,
          documentNumber: document.documentNumber, birthDate: this.parseBirthDate(data.birthDate),
          sex: optionalString(data, 'sex'), birthPlace: optionalString(data, 'birthPlace'),
          department: optionalString(data, 'department'), province: optionalString(data, 'province'),
          district: optionalString(data, 'district'), address: optionalString(data, 'address'),
        };
        let student: any;
        try {
          student = await tx.student.create({ data: studentData });
        } catch (error) {
          if (this.isIdentityUniqueConflict(error)) {
            throw new ConflictException({ code: 'STUDENT_IDENTITY_DUPLICATE', message: 'Ya existe un estudiante con ese tipo y número de documento.' });
          }
          throw error;
        }
        await tx.guardianStudent.create({ data: { guardianUserId: request.submittedByUserId, studentId: student.id } });
        const updated = await tx.enrollmentRequest.updateMany({
          where: { id: request.id, requestKind: request.requestKind, studentId: null, status: 'EN_REVISION' },
          data: { studentId: student.id, status: 'APROBADA' },
        });
        if (updated.count !== 1) throw new ConflictException('La solicitud cambió de estado. Intente nuevamente.');
        return this.finishEnrollment(tx, request, input.actorUserId, student, allocation);
      }

      const updated = await tx.enrollmentRequest.updateMany({ where: { id: request.id, status: 'EN_REVISION' }, data: { status: 'APROBADA' } });
      if (updated.count !== 1) throw new ConflictException('La solicitud cambió de estado. Intente nuevamente.');
      return this.finishEnrollment(tx, request, input.actorUserId, null, allocation);
      // READ COMMITTED is intentional here. The period row and classroom
      // advisory locks serialize competing approvals. Under SERIALIZABLE, a
      // transaction waiting on those locks keeps its earlier snapshot; it can
      // then fail with P2034 before observing the committed classroom count,
      // instead of returning the domain-specific two-student limit conflict.
      // Each occupancy check runs as a statement after acquiring the lock, so
      // READ COMMITTED sees the previous approval's committed enrollment.
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    } catch (error) {
      if (this.isSerializationConflict(error)) {
        throw new ConflictException('La solicitud o la disponibilidad cambiaron durante la aprobación. Vuelva a cargar el expediente.');
      }
      throw error;
    }
  }

  private async prepareAllocation(tx: Prisma.TransactionClient, request: any, approval: ApproveEnrollmentRequestDto, assessments: any[]) {
    const period = await tx.academicPeriod.findUnique({ where: { id: request.periodId }, select: { academicYear: true } });
    if (period?.academicYear === 2027 && request.requestKind !== null && !approval.assignedVacancyId) {
      throw new BadRequestException({ code: 'ASSIGNED_VACANCY_REQUIRED', message: 'Para solicitudes explícitas del periodo 2027, la administración debe indicar la vacante definitiva.' });
    }
    const assignedVacancyId = approval.assignedVacancyId ?? request.vacancyId;
    const vacancy = await tx.vacancy.findFirst({
      where: { id: assignedVacancyId, periodId: request.periodId, gradeId: request.gradeId },
      select: { id: true, periodId: true, gradeId: true, sectionId: true, capacity: true, occupiedCount: true },
    });
    if (!vacancy) throw new NotFoundException('La vacante asignada no existe o no corresponde al periodo y grado de la solicitud.');
    if (vacancy.occupiedCount >= vacancy.capacity) throw new ConflictException('No existen cupos disponibles en la vacante asignada.');

    const disability = assessments.filter((a) => a.assessmentType === 'PRIORITY' && a.criterionCode === 'DISABILITY').at(-1);
    const disabilityPriorityEligible: boolean | null = disability?.result === 'CONFIRMED' ? true : disability?.result === 'NOT_CONFIRMED' ? false : null;
    const disabilityPolicy = request.periodId
      ? await tx.disabilityPriorityPolicy.findUnique({ where: { periodId: request.periodId }, select: { enabled: true } })
      : null;
    if (disabilityPolicy?.enabled && disabilityPriorityEligible === null) {
      throw new ConflictException({ code: 'DISABILITY_CLASSIFICATION_REQUIRED', message: 'El límite está activo; la evaluación de discapacidad debe quedar clasificada antes de aprobar.' });
    }
    if (disabilityPolicy?.enabled && disabilityPriorityEligible === true) {
      const lock = await tx.$queryRaw<Array<{ locked: number }>>(Prisma.sql`
        WITH lock_acquired AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtextextended(
            'disability-classroom:' || ${request.periodId}::text || ':' || ${vacancy.sectionId}::text, 0
          ))
        ) SELECT 1::integer AS locked FROM lock_acquired
      `);
      if (lock.length !== 1) throw new Error('No se pudo adquirir el bloqueo del aula.');
      const occupancy = await tx.$queryRaw<Array<{ count: number }>>(Prisma.sql`
        SELECT count(*)::integer AS count
        FROM "ENROLLMENT" e JOIN "VACANCY" v ON v."id" = e."vacancy_id" AND v."period_id" = e."period_id"
        WHERE e."period_id" = ${request.periodId}::uuid AND v."section_id" = ${vacancy.sectionId}::uuid
          AND e."disability_priority_eligible" IS TRUE
      `);
      if ((occupancy[0]?.count ?? 0) >= 2) {
        throw new ConflictException({ code: 'DISABILITY_CLASSROOM_LIMIT_REACHED', message: 'El aula ya alcanzó el máximo de dos matrículas con prioridad por discapacidad confirmada.' });
      }
    }

    return { vacancy, disabilityPriorityEligible };
  }

  private async finishEnrollment(tx: Prisma.TransactionClient, request: any, actorUserId: string, student: any, allocation: Awaited<ReturnType<ApproveEnrollmentRequestUseCase['prepareAllocation']>>) {
    const { vacancy, disabilityPriorityEligible } = allocation;
    const updatedVacancy = await tx.vacancy.updateMany({
      where: { id: vacancy.id, capacity: vacancy.capacity, occupiedCount: vacancy.occupiedCount },
      data: { occupiedCount: { increment: 1 } },
    });
    if (updatedVacancy.count !== 1) throw new ConflictException('La disponibilidad de la vacante cambió. Intente nuevamente.');

    const enrollment = await tx.enrollment.create({
      data: {
        requestId: request.id,
        studentId: student?.id ?? request.studentId,
        periodId: request.periodId,
        vacancyId: vacancy.id,
        gradeId: request.gradeId,
        disabilityPriorityEligible,
        approvedAt: new Date(),
      },
    });
    const review = await tx.requestReview.create({
      data: { requestId: request.id, actorUserId, action: 'APROBADA', comment: 'La solicitud fue aprobada y se registró la matrícula.' },
    });
    return {
      requestId: request.id, previousStatus: 'EN_REVISION', currentStatus: 'APROBADA',
      ...(student ? { student } : {}), enrollment,
      vacancy: { id: vacancy.id, previousOccupiedCount: vacancy.occupiedCount, currentOccupiedCount: vacancy.occupiedCount + 1, capacity: vacancy.capacity },
      review,
    };
  }

  private parseBirthDate(value: unknown): Date | null {
    if (value === undefined || value === null) return null;
    if (typeof value !== 'string' || Number.isNaN(new Date(value).getTime())) throw new ConflictException('La fecha de nacimiento provisional no tiene un formato válido.');
    return new Date(value);
  }

  private async validateFirstGradeAge(tx: Prisma.TransactionClient, periodId: string, gradeId: string, submittedData: Record<string, unknown>) {
    const [period, grade] = await Promise.all([
      tx.academicPeriod.findUnique({ where: { id: periodId }, select: { academicYear: true } }),
      tx.grade.findUnique({ where: { id: gradeId }, select: { sortOrder: true, educationLevel: { select: { code: true } } } }),
    ]);
    if (period?.academicYear !== 2027 || grade?.educationLevel.code !== 'PRIMARIA' || grade.sortOrder !== 1) return;
    const birthDate = this.parseBirthDate(submittedData.birthDate);
    const cutoff = new Date(Date.UTC(2021, 2, 31));
    if (!birthDate || birthDate > cutoff) {
      throw new ConflictException({ code: 'FIRST_GRADE_MINIMUM_AGE_NOT_MET', message: 'Para primer grado 2027, la fecha de nacimiento debe acreditar seis años cumplidos al 31/03/2027.' });
    }
  }

  private isIdentityUniqueConflict(error: unknown): boolean {
    if (!isRecord(error) || error.code !== 'P2002') return false;
    const target = error.meta && isRecord(error.meta) ? error.meta.target : undefined;
    return typeof target === 'string' ? target.includes('student_document_identity_normalized_uq') : Array.isArray(target) && target.some((part) => String(part).includes('document'));
  }

  private isSerializationConflict(error: unknown): boolean {
    if (!isRecord(error)) return false;
    if (error.code === 'P2034') return true;
    const meta = error.meta;
    return isRecord(meta) && (meta.code === '40001' || meta.sqlState === '40001');
  }
}
