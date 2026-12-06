import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import type { NewStudentApplicantDto } from '../presentation/dto/create-new-student-enrollment-request.dto.js';

const APPLICANT_FIELDS = [
  'givenNames',
  'paternalSurname',
  'maternalSurname',
  'documentType',
  'documentNumber',
  'birthDate',
  'sex',
  'birthPlace',
  'department',
  'province',
  'district',
  'address',
  'identityDocuments',
  'disability',
] as const;

interface JsonRecord {
  [key: string]: JsonValue;
}
type JsonValue = string | number | boolean | null | JsonValue[] | JsonRecord;
type ChangeEntry = {
  field: string;
  previousValue: JsonValue;
  previousValuePresent: boolean;
  newValue: JsonValue;
  newValuePresent: boolean;
  changedBy: string;
  changedAt: string;
};

function isJsonRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeApplicant(input: NewStudentApplicantDto): JsonRecord {
  const source = input as unknown as Record<string, unknown>;
  const output: JsonRecord = {};
  for (const field of APPLICANT_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(source, field)) continue;
    const value = source[field];
    if (value === undefined) continue;

    if (field === 'identityDocuments' && Array.isArray(value)) {
      output[field] = value.map((document) => {
        const item = document as Record<string, unknown>;
        return Object.fromEntries(
          ['documentType', 'documentNumber']
            .filter((key) => item[key] !== undefined)
            .map((key) => [key, item[key]]),
        ) as JsonRecord;
      }) as JsonValue[];
      continue;
    }

    if (field === 'disability' && isJsonRecord(value)) {
      const disability: Record<string, unknown> = {};
      for (const key of ['declared', 'supportingDocumentTypes']) {
        if (value[key] !== undefined) disability[key] = value[key];
      }
      output[field] = disability as JsonRecord;
      continue;
    }

    output[field] = value as JsonValue;
  }
  return output;
}

function mergeApplicant(current: JsonRecord, patch: JsonRecord): JsonRecord {
  const result: JsonRecord = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    const existing = result[key];
    result[key] = isJsonRecord(existing) && isJsonRecord(value)
      ? mergeApplicant(existing, value)
      : value;
  }
  return result;
}

function canonicalJson(value: JsonValue): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (isJsonRecord(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key]!)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function collectChanges(
  previous: JsonRecord,
  next: JsonRecord,
  changedBy: string,
  changedAt: string,
  prefix = '',
): ChangeEntry[] {
  const changes: ChangeEntry[] = [];
  const keys = new Set([...Object.keys(previous), ...Object.keys(next)]);
  for (const key of keys) {
    if (!prefix && key === 'changeHistory') continue;
    const oldValue = previous[key];
    const newValue = next[key];
    const path = prefix ? `${prefix}.${key}` : key;
    if (oldValue === undefined || newValue === undefined) {
      changes.push({
        field: path,
        previousValue: oldValue ?? null,
        previousValuePresent: oldValue !== undefined,
        newValue: newValue ?? null,
        newValuePresent: newValue !== undefined,
        changedBy,
        changedAt,
      });
    } else if (isJsonRecord(oldValue) && isJsonRecord(newValue)) {
      changes.push(...collectChanges(oldValue, newValue, changedBy, changedAt, path));
    } else if (canonicalJson(oldValue) !== canonicalJson(newValue)) {
      changes.push({
        field: path,
        previousValue: oldValue,
        previousValuePresent: true,
        newValue,
        newValuePresent: true,
        changedBy,
        changedAt,
      });
    }
  }
  return changes;
}

@Injectable()
export class ResubmitEnrollmentRequestUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(
    requestId: string,
    guardianUserId: string,
    applicantCorrection?: NewStudentApplicantDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const request = await tx.enrollmentRequest.findUnique({
        where: { id: requestId },
        select: {
          id: true,
          requestKind: true,
          studentId: true,
          submittedByUserId: true,
          status: true,
        },
      });

      if (!request) throw new NotFoundException('La solicitud no existe.');
      if (request.submittedByUserId !== guardianUserId) {
        throw new ForbiddenException('El apoderado no es titular de esta solicitud.');
      }

      let guardianLinkFound = request.requestKind === 'NEW_STUDENT' || request.requestKind === 'TRANSFER';
      if (!guardianLinkFound && request.studentId !== null) {
        const guardianLink = await tx.guardianStudent.findUnique({
          where: {
            guardianUserId_studentId: {
              guardianUserId,
              studentId: request.studentId,
            },
          },
        });
        guardianLinkFound = guardianLink !== null;
      }
      if (!guardianLinkFound) {
        throw new ForbiddenException('El apoderado no está vinculado al estudiante de esta solicitud.');
      }

      if (request.status !== 'OBSERVADA') {
        throw new ConflictException('Solo se pueden subsanar solicitudes en estado OBSERVADA.');
      }

      if (request.requestKind === 'NEW_STUDENT' || request.requestKind === 'TRANSFER') {
        if (!applicantCorrection) {
          throw new BadRequestException('Debe enviar los datos corregidos del postulante.');
        }
        const applicant = await tx.enrollmentRequestApplicant.findUnique({
          where: { requestId },
          select: { submittedData: true },
        });
        if (!applicant || !isJsonRecord(applicant.submittedData)) {
          throw new ConflictException('La solicitud no tiene datos de postulante que se puedan subsanar.');
        }

        const currentData = applicant.submittedData as JsonRecord;
        const correction = sanitizeApplicant(applicantCorrection);
        const nextData = mergeApplicant(currentData, correction);
        const changedAt = new Date().toISOString();
        const changes = collectChanges(currentData, nextData, guardianUserId, changedAt);
        const existingHistory = Array.isArray(currentData.changeHistory)
          ? currentData.changeHistory
          : [];
        if (changes.length > 0) {
          nextData.changeHistory = [...existingHistory, ...changes] as unknown as JsonValue[];
        }

        await tx.enrollmentRequestApplicant.update({
          where: { requestId },
          data: { submittedData: nextData as Prisma.InputJsonObject },
        });
      } else if (applicantCorrection !== undefined) {
        throw new BadRequestException('Los datos provisionales solo se actualizan en solicitudes NEW_STUDENT o TRANSFER.');
      }

      const updated = await tx.enrollmentRequest.updateMany({
        where: {
          id: requestId,
          submittedByUserId: guardianUserId,
          status: 'OBSERVADA',
        },
        data: { status: 'PENDIENTE' },
      });
      if (updated.count !== 1) {
        throw new ConflictException('La solicitud cambió de estado. Intente nuevamente.');
      }

      const review = await tx.requestReview.create({
        data: {
          requestId,
          actorUserId: guardianUserId,
          action: 'SUBSANADA',
          comment: 'El apoderado volvió a presentar la solicitud.',
        },
      });

      return {
        requestId,
        previousStatus: 'OBSERVADA',
        currentStatus: 'PENDIENTE',
        review,
      };
    });
  }
}
