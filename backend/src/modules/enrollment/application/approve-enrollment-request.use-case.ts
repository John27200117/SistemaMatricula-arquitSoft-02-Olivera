import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import type { ApproveEnrollmentRequestDto } from '../presentation/dto/approve-enrollment-request.dto.js';

interface ApproveEnrollmentRequestInput {
  actorUserId: string;
}

interface SelectedIdentityDocument {
  documentType: string;
  documentNumber: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function identityKey(documentType: string, documentNumber: string): string {
  return JSON.stringify([documentType.trim().toUpperCase(), documentNumber.trim().toUpperCase()]);
}

function requireOptionalString(data: Record<string, unknown>, field: string): string | null {
  const value = data[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new ConflictException(`El campo ${field} de los datos provisionales no tiene un formato válido.`);
  }
  return value;
}

function selectDeclaredIdentityDocument(
  submittedData: Record<string, unknown>,
  approval: ApproveEnrollmentRequestDto,
): SelectedIdentityDocument {
  const requestedType = approval.documentType;
  const requestedNumber = approval.documentNumber;
  if (!requestedType?.trim() || !requestedNumber?.trim()) {
    throw new BadRequestException('Debe seleccionar el tipo y número del documento definitivo.');
  }

  const candidates: SelectedIdentityDocument[] = [];
  const rootType = submittedData.documentType;
  const rootNumber = submittedData.documentNumber;
  if (typeof rootType === 'string' && typeof rootNumber === 'string' && rootType.trim() && rootNumber.trim()) {
    candidates.push({ documentType: rootType, documentNumber: rootNumber });
  }

  const identityDocuments = submittedData.identityDocuments;
  if (Array.isArray(identityDocuments)) {
    for (const candidate of identityDocuments) {
      if (!isRecord(candidate)) continue;
      const documentType = candidate.documentType;
      const documentNumber = candidate.documentNumber;
      if (
        typeof documentType === 'string' && documentType.trim() &&
        typeof documentNumber === 'string' && documentNumber.trim()
      ) {
        candidates.push({ documentType, documentNumber });
      }
    }
  }

  const uniqueCandidates = [...new Map(candidates.map((candidate) => [
    identityKey(candidate.documentType, candidate.documentNumber),
    candidate,
  ])).values()];
  const selected = uniqueCandidates.find((candidate) =>
    identityKey(candidate.documentType, candidate.documentNumber) === identityKey(requestedType, requestedNumber),
  );
  if (!selected) {
    throw new BadRequestException('El documento seleccionado no está declarado por el postulante.');
  }
  return selected;
}

@Injectable()
export class ApproveEnrollmentRequestUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(
    requestId: string,
    input: ApproveEnrollmentRequestInput,
    approval: ApproveEnrollmentRequestDto = {},
  ) {
    return this.prisma.$transaction(async (tx) => {
      const request = await tx.enrollmentRequest.findUnique({
        where: { id: requestId },
        select: {
          id: true,
          requestKind: true,
          studentId: true,
          submittedByUserId: true,
          periodId: true,
          vacancyId: true,
          requirementSetId: true,
          status: true,
        },
      });

      if (!request) throw new NotFoundException('La solicitud no existe.');

      if (request.requestKind === 'NEW_STUDENT') {
        return this.approveNewStudent(tx, request, input.actorUserId, approval ?? {});
      }

      // Keep the existing RATIFICATION and legacy request path unchanged.
      if (request.requestKind !== null && request.requestKind !== 'RATIFICATION') {
        throw new ConflictException('La modalidad de la solicitud no se puede aprobar mediante este flujo.');
      }
      if (request.studentId === null) {
        throw new ConflictException('No se puede aprobar una solicitud sin un estudiante vinculado.');
      }
      if (request.status !== 'EN_REVISION') {
        throw new ConflictException('Solo se pueden aprobar solicitudes en estado EN_REVISION.');
      }

      const vacancy = await tx.vacancy.findUnique({
        where: { id: request.vacancyId },
        select: { id: true, capacity: true, occupiedCount: true },
      });
      if (!vacancy) throw new NotFoundException('La vacante de la solicitud no existe.');
      if (vacancy.occupiedCount >= vacancy.capacity) {
        throw new ConflictException('No existen cupos disponibles para aprobar esta solicitud.');
      }

      const updatedRequest = await tx.enrollmentRequest.updateMany({
        where: { id: requestId, status: 'EN_REVISION' },
        data: { status: 'APROBADA' },
      });
      if (updatedRequest.count !== 1) {
        throw new ConflictException('La solicitud cambió de estado. Intente nuevamente.');
      }

      const updatedVacancy = await tx.vacancy.updateMany({
        where: {
          id: vacancy.id,
          capacity: vacancy.capacity,
          occupiedCount: vacancy.occupiedCount,
        },
        data: { occupiedCount: { increment: 1 } },
      });
      if (updatedVacancy.count !== 1) {
        throw new ConflictException('La disponibilidad de la vacante cambió. Intente nuevamente.');
      }

      const enrollment = await tx.enrollment.create({
        data: {
          requestId: request.id,
          studentId: request.studentId,
          periodId: request.periodId,
          vacancyId: request.vacancyId,
          approvedAt: new Date(),
        },
      });
      const review = await tx.requestReview.create({
        data: {
          requestId,
          actorUserId: input.actorUserId,
          action: 'APROBADA',
          comment: 'La solicitud fue aprobada y se registró la matrícula.',
        },
      });

      return {
        requestId,
        previousStatus: 'EN_REVISION',
        currentStatus: 'APROBADA',
        enrollment,
        vacancy: {
          id: vacancy.id,
          previousOccupiedCount: vacancy.occupiedCount,
          currentOccupiedCount: vacancy.occupiedCount + 1,
          capacity: vacancy.capacity,
        },
        review,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  private async approveNewStudent(
    tx: Prisma.TransactionClient,
    request: {
      id: string;
      requestKind: string | null;
      studentId: string | null;
      submittedByUserId: string;
      periodId: string;
      vacancyId: string;
      requirementSetId: string;
      status: string;
    },
    actorUserId: string,
    approval: ApproveEnrollmentRequestDto,
  ) {
    if (request.status !== 'EN_REVISION') {
      throw new ConflictException('Solo se pueden aprobar solicitudes en estado EN_REVISION.');
    }
    if (request.studentId !== null) {
      throw new ConflictException('La solicitud NEW_STUDENT ya tiene un estudiante vinculado.');
    }

    const applicant = await tx.enrollmentRequestApplicant.findUnique({
      where: { requestId: request.id },
      select: { submittedData: true },
    });
    if (!applicant || !isRecord(applicant.submittedData)) {
      throw new ConflictException('La solicitud no contiene datos provisionales válidos del postulante.');
    }
    const submittedData = applicant.submittedData;
    const selectedDocument = selectDeclaredIdentityDocument(submittedData, approval);

    const studentData = {
      givenNames: requireOptionalString(submittedData, 'givenNames'),
      paternalSurname: requireOptionalString(submittedData, 'paternalSurname'),
      maternalSurname: requireOptionalString(submittedData, 'maternalSurname'),
      documentType: selectedDocument.documentType,
      documentNumber: selectedDocument.documentNumber,
      birthDate: this.parseBirthDate(submittedData.birthDate),
      sex: requireOptionalString(submittedData, 'sex'),
      birthPlace: requireOptionalString(submittedData, 'birthPlace'),
      department: requireOptionalString(submittedData, 'department'),
      province: requireOptionalString(submittedData, 'province'),
      district: requireOptionalString(submittedData, 'district'),
      address: requireOptionalString(submittedData, 'address'),
    };

    const requirementSet = await tx.requirementSet.findUnique({
      where: { id: request.requirementSetId },
      select: {
        id: true,
        academicPeriodId: true,
        status: true,
        items: { where: { isRequired: true }, select: { id: true } },
      },
    });
    if (
      !requirementSet ||
      requirementSet.status !== 'PUBLISHED' ||
      requirementSet.academicPeriodId !== request.periodId
    ) {
      throw new ConflictException('El conjunto de requisitos asociado no existe o no está publicado para el periodo de la solicitud.');
    }

    const requiredItemIds = requirementSet.items.map((item) => item.id);
    if (requiredItemIds.length > 0) {
      const documents = await tx.requestDocument.findMany({
        where: {
          requestId: request.id,
          requirementSetId: requirementSet.id,
          requirementSetItemId: { in: requiredItemIds },
        },
        select: { requirementSetItemId: true },
      });
      const suppliedIds = new Set(documents.map((document) => document.requirementSetItemId));
      const missingRequiredItem = requiredItemIds.find((id) => !suppliedIds.has(id));
      if (missingRequiredItem) {
        throw new ConflictException('Falta registrar uno o más documentos de requisitos obligatorios.');
      }
    }

    const vacancy = await tx.vacancy.findUnique({
      where: { id: request.vacancyId },
      select: { id: true, periodId: true, capacity: true, occupiedCount: true },
    });
    if (!vacancy || vacancy.periodId !== request.periodId) {
      throw new NotFoundException('La vacante de la solicitud no existe para el periodo indicado.');
    }
    if (vacancy.occupiedCount >= vacancy.capacity) {
      throw new ConflictException('No existen cupos disponibles para aprobar esta solicitud.');
    }

    // Serialize approvals for the same normalized identity. The CTE returns an
    // integer so PrismaPg never has to deserialize PostgreSQL's void result.
    const lockRows = await tx.$queryRaw<Array<{ locked: number }>>(Prisma.sql`
      WITH lock_acquired AS MATERIALIZED (
        SELECT pg_advisory_xact_lock(hashtextextended(
          jsonb_build_array(upper(btrim(${selectedDocument.documentType})), upper(btrim(${selectedDocument.documentNumber})))::text,
          0
        ))
      )
      SELECT 1::integer AS locked FROM lock_acquired
    `);
    if (lockRows.length !== 1) throw new Error('No se pudo adquirir el bloqueo de identidad.');

    const duplicateStudents = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id"::text AS "id"
      FROM "STUDENT"
      WHERE upper(btrim("document_type")) = upper(btrim(${selectedDocument.documentType}))
        AND upper(btrim("document_number")) = upper(btrim(${selectedDocument.documentNumber}))
      LIMIT 1
    `);
    if (duplicateStudents.length > 0) {
      throw new ConflictException({
        code: 'STUDENT_DOCUMENT_REQUIRES_REVIEW',
        message: 'Ya existe un estudiante con ese tipo y número de documento. Se requiere revisión administrativa.',
      });
    }

    const student = await tx.student.create({ data: studentData });
    await tx.guardianStudent.create({
      data: {
        guardianUserId: request.submittedByUserId,
        studentId: student.id,
      },
    });

    const approvedRequest = await tx.enrollmentRequest.updateMany({
      where: {
        id: request.id,
        requestKind: 'NEW_STUDENT',
        studentId: null,
        status: 'EN_REVISION',
      },
      data: { studentId: student.id, status: 'APROBADA' },
    });
    if (approvedRequest.count !== 1) {
      throw new ConflictException('La solicitud cambió de estado. Intente nuevamente.');
    }

    const enrollment = await tx.enrollment.create({
      data: {
        requestId: request.id,
        studentId: student.id,
        periodId: request.periodId,
        vacancyId: request.vacancyId,
        approvedAt: new Date(),
      },
    });

    const updatedVacancy = await tx.vacancy.updateMany({
      where: {
        id: vacancy.id,
        capacity: vacancy.capacity,
        occupiedCount: vacancy.occupiedCount,
      },
      data: { occupiedCount: { increment: 1 } },
    });
    if (updatedVacancy.count !== 1) {
      throw new ConflictException('La disponibilidad de la vacante cambió. Intente nuevamente.');
    }

    const review = await tx.requestReview.create({
      data: {
        requestId: request.id,
        actorUserId,
        action: 'APROBADA',
        comment: 'La solicitud fue aprobada y se registró la matrícula.',
      },
    });

    return {
      requestId: request.id,
      previousStatus: 'EN_REVISION',
      currentStatus: 'APROBADA',
      student,
      enrollment,
      vacancy: {
        id: vacancy.id,
        previousOccupiedCount: vacancy.occupiedCount,
        currentOccupiedCount: vacancy.occupiedCount + 1,
        capacity: vacancy.capacity,
      },
      review,
    };
  }

  private parseBirthDate(value: unknown): Date | null {
    if (value === undefined || value === null) return null;
    if (typeof value !== 'string') {
      throw new ConflictException('La fecha de nacimiento provisional no tiene un formato válido.');
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new ConflictException('La fecha de nacimiento provisional no tiene un formato válido.');
    }
    return date;
  }
}
