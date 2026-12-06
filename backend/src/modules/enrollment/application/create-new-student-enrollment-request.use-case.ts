import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import type { IdempotentOutcome } from './create-enrollment-request.use-case.js';
import type { CreateNewStudentEnrollmentRequestDto } from '../presentation/dto/create-new-student-enrollment-request.dto.js';

const OPERATION_SCOPE = 'POST:/api/v1/enrollment-requests/new-student';
const KEY_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/;

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .filter((key) => record[key] !== undefined)
        .sort()
        .map((key) => [key, canonicalize(record[key])]),
    );
  }
  return value;
}

export function createNewStudentRequestFingerprint(
  dto: CreateNewStudentEnrollmentRequestDto,
): string {
  const normalized = canonicalize({
    vacancyId: dto.vacancyId.toLowerCase(),
    enrollmentTypeId: dto.enrollmentTypeId.toLowerCase(),
    applicant: dto.applicant,
  });

  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

function normalizeExceptionBody(error: HttpException): object {
  const response = error.getResponse();
  if (response !== null && typeof response === 'object') return response;

  return {
    statusCode: error.getStatus(),
    message: response,
    ...(error.errorCode !== undefined && { errorCode: error.errorCode }),
  };
}

@Injectable()
export class CreateNewStudentEnrollmentRequestUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(
    dto: CreateNewStudentEnrollmentRequestDto,
    submittedByUserId: string,
    idempotencyKey?: string,
  ): Promise<IdempotentOutcome> {
    if (!idempotencyKey || !KEY_PATTERN.test(idempotencyKey)) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_INVALID',
        message: 'Idempotency-Key es obligatorio; use entre 8 y 128 caracteres permitidos.',
      });
    }

    const fingerprint = createNewStudentRequestFingerprint(dto);

    return this.prisma.$transaction(async (tx) => {
      const inserted = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        INSERT INTO "IDEMPOTENCY_RECORD"
          ("id", "user_id", "operation_scope", "key", "request_fingerprint", "processing_status", "created_at")
        VALUES
          (gen_random_uuid(), ${submittedByUserId}::uuid, ${OPERATION_SCOPE}, ${idempotencyKey}, ${fingerprint}, 'PROCESSING', NOW())
        ON CONFLICT ("user_id", "operation_scope", "key") DO NOTHING
        RETURNING "id"::text AS "id"
      `);

      if (inserted.length === 0) {
        const existing = await tx.idempotencyRecord.findUnique({
          where: {
            userId_operationScope_key: {
              userId: submittedByUserId,
              operationScope: OPERATION_SCOPE,
              key: idempotencyKey,
            },
          },
        });
        return this.replayOrConflict(existing, fingerprint);
      }

      const recordId = inserted[0]?.id;
      if (!recordId) throw new Error('The idempotency claim did not return its identifier.');

      try {
        const body = await this.createRequest(dto, submittedByUserId, tx);
        await tx.idempotencyRecord.update({
          where: { id: recordId },
          data: {
            processingStatus: 'COMPLETED',
            responseStatus: 201,
            responseBody: body as Prisma.InputJsonValue,
          },
        });
        return { status: 201, body, replayed: false };
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;

        const outcome = {
          status: error.getStatus(),
          body: normalizeExceptionBody(error),
        };
        await tx.idempotencyRecord.update({
          where: { id: recordId },
          data: {
            processingStatus: 'COMPLETED',
            responseStatus: outcome.status,
            responseBody: outcome.body as Prisma.InputJsonValue,
          },
        });
        return { ...outcome, replayed: false };
      }
    });
  }

  private replayOrConflict(
    existing: {
      requestFingerprint: string;
      processingStatus: string;
      responseStatus: number | null;
      responseBody: Prisma.JsonValue | null;
    } | null,
    fingerprint: string,
  ): IdempotentOutcome {
    if (!existing) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_IN_PROGRESS',
        message: 'La operación con esta clave sigue en proceso.',
      });
    }
    if (existing.requestFingerprint !== fingerprint) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_KEY_REUSED',
        message: 'La clave Idempotency-Key ya fue usada con datos diferentes.',
      });
    }
    if (
      existing.processingStatus !== 'COMPLETED' ||
      existing.responseStatus === null ||
      existing.responseBody === null
    ) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_IN_PROGRESS',
        message: 'La operación con esta clave sigue en proceso.',
      });
    }

    return {
      status: existing.responseStatus,
      body: existing.responseBody,
      replayed: true,
    };
  }

  private async createRequest(
    dto: CreateNewStudentEnrollmentRequestDto,
    submittedByUserId: string,
    tx: Prisma.TransactionClient,
  ) {
    const enrollmentType = await tx.enrollmentType.findUnique({
      where: { id: dto.enrollmentTypeId },
      select: { id: true, code: true, isActive: true },
    });
    if (!enrollmentType || !enrollmentType.isActive || enrollmentType.code !== 'MATRICULA_NUEVA') {
      throw new BadRequestException({
        code: 'ENROLLMENT_TYPE_FLOW_MISMATCH',
        message: 'Este endpoint solo acepta el tipo MATRICULA_NUEVA activo.',
      });
    }

    const vacancy = await tx.vacancy.findUnique({
      where: { id: dto.vacancyId },
      select: { id: true, periodId: true, gradeId: true, capacity: true, occupiedCount: true },
    });
    if (!vacancy) throw new NotFoundException('La vacante indicada no existe.');
    if (vacancy.occupiedCount >= vacancy.capacity) {
      throw new ConflictException('La vacante seleccionada no tiene cupos disponibles.');
    }

    const requirementSet = await tx.requirementSet.findFirst({
      where: {
        enrollmentTypeId: enrollmentType.id,
        academicPeriodId: vacancy.periodId,
        status: 'PUBLISHED',
      },
      select: { id: true },
    });
    if (!requirementSet) {
      throw new BadRequestException(
        'No existe un conjunto de requisitos publicado para este tipo de matrícula y periodo.',
      );
    }

    const request = await tx.enrollmentRequest.create({
      data: {
        requestKind: 'NEW_STUDENT',
        studentId: null,
        submittedByUserId,
        vacancyId: vacancy.id,
        gradeId: vacancy.gradeId,
        periodId: vacancy.periodId,
        requirementSetId: requirementSet.id,
        status: 'PENDIENTE',
      },
      select: {
        id: true,
        requestKind: true,
        studentId: true,
        submittedByUserId: true,
        vacancyId: true,
        periodId: true,
        requirementSetId: true,
        status: true,
        createdAt: true,
      },
    });

    const submittedData = JSON.parse(
      JSON.stringify(dto.applicant),
    ) as Prisma.InputJsonValue;
    await tx.enrollmentRequestApplicant.create({
      data: {
        requestId: request.id,
        submittedData,
      },
    });

    return request;
  }
}
