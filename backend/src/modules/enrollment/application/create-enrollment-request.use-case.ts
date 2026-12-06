import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../../../generated/prisma/client.js';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import type { CreateEnrollmentRequestDto } from '../presentation/dto/create-enrollment-request.dto.js';

const OPERATION_SCOPE = 'POST:/api/v1/enrollment-requests';
const KEY_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/;

export function createRequestFingerprint(dto: CreateEnrollmentRequestDto): string {
  return createHash('sha256')
    .update(JSON.stringify({
      studentId: dto.studentId.toLowerCase(),
      vacancyId: dto.vacancyId.toLowerCase(),
      enrollmentTypeId: dto.enrollmentTypeId.toLowerCase(),
    }))
    .digest('hex');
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

export interface IdempotentOutcome {
  status: number;
  body: unknown;
  replayed: boolean;
}

@Injectable()
export class CreateEnrollmentRequestUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(
    dto: CreateEnrollmentRequestDto,
    submittedByUserId: string,
    idempotencyKey?: string,
  ): Promise<IdempotentOutcome> {
    if (!idempotencyKey || !KEY_PATTERN.test(idempotencyKey)) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_INVALID',
        message: 'Idempotency-Key es obligatorio; use entre 8 y 128 caracteres: letras, números, punto, guion, guion bajo o tilde.',
      });
    }

    const fingerprint = createRequestFingerprint(dto);

    try {
      return await this.prisma.$transaction(async (tx) => {
        // PostgreSQL serializes concurrent claims on the unique key. ON CONFLICT
        // keeps the losing transaction usable so it can read the committed result.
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
            where: { userId_operationScope_key: { userId: submittedByUserId, operationScope: OPERATION_SCOPE, key: idempotencyKey } },
          });
          return this.replayOrConflict(existing, fingerprint);
        }

        const recordId = inserted[0]!.id;
        try {
          const body = await this.createRequest(dto, submittedByUserId, tx);
          await tx.idempotencyRecord.update({
            where: { id: recordId },
            data: { processingStatus: 'COMPLETED', responseStatus: 201, responseBody: body as Prisma.InputJsonValue },
          });
          return { status: 201, body, replayed: false };
        } catch (error) {
          // Business exceptions occur before a failed SQL statement and are safe to
          // persist. Technical/database errors escape and roll back both writes.
          if (!(error instanceof HttpException)) throw error;
          const outcome = { status: error.getStatus(), body: normalizeExceptionBody(error) };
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
    } catch (error) {
      // A unique-conflict loser only reaches here if another database uniqueness
      // constraint failed. The claim itself uses ON CONFLICT and does not throw.
      if ((error as { code?: string })?.code === 'P2002') throw error;
      throw error;
    }
  }

  private replayOrConflict(existing: any, fingerprint: string): IdempotentOutcome {
    if (!existing) {
      throw new ConflictException({ code: 'IDEMPOTENCY_IN_PROGRESS', message: 'La operación con esta clave sigue en proceso.' });
    }
    if (existing.requestFingerprint !== fingerprint) {
      throw new ConflictException({ code: 'IDEMPOTENCY_KEY_REUSED', message: 'La clave Idempotency-Key ya fue usada con datos diferentes.' });
    }
    if (existing.processingStatus !== 'COMPLETED' || existing.responseStatus == null || existing.responseBody == null) {
      throw new ConflictException({ code: 'IDEMPOTENCY_IN_PROGRESS', message: 'La operación con esta clave sigue en proceso.' });
    }
    return { status: existing.responseStatus, body: existing.responseBody, replayed: true };
  }

  private async createRequest(dto: CreateEnrollmentRequestDto, submittedByUserId: string, tx: any) {
    const guardianLink = await tx.guardianStudent.findUnique({
      where: { guardianUserId_studentId: { guardianUserId: submittedByUserId, studentId: dto.studentId } },
    });
    if (!guardianLink) throw new ForbiddenException('El apoderado no está vinculado al estudiante indicado.');

    const enrollmentType = await tx.enrollmentType.findUnique({ where: { id: dto.enrollmentTypeId } });
    if (!enrollmentType || !enrollmentType.isActive || enrollmentType.code !== 'RATIFICACION') {
      throw new BadRequestException({
        code: 'ENROLLMENT_TYPE_FLOW_MISMATCH',
        message: 'Este endpoint solo acepta el tipo RATIFICACION activo.',
      });
    }

    const vacancy = await tx.vacancy.findUnique({ where: { id: dto.vacancyId } });
    if (!vacancy) throw new NotFoundException('La vacante indicada no existe.');
    if (vacancy.occupiedCount >= vacancy.capacity) throw new ConflictException('La vacante seleccionada no tiene cupos disponibles.');

    const existingEnrollment = await tx.enrollment.findFirst({ where: { studentId: dto.studentId, periodId: vacancy.periodId } });
    if (existingEnrollment) throw new ConflictException('El estudiante ya tiene una matrícula registrada en este periodo.');

    const existingRequest = await tx.enrollmentRequest.findFirst({
      where: { studentId: dto.studentId, periodId: vacancy.periodId, status: { in: ['PENDIENTE', 'EN_REVISION', 'OBSERVADA'] } },
    });
    if (existingRequest) throw new ConflictException('El estudiante ya tiene una solicitud activa para este periodo.');

    const requirementSet = await tx.requirementSet.findFirst({
      where: { enrollmentTypeId: enrollmentType.id, academicPeriodId: vacancy.periodId, status: 'PUBLISHED' },
      select: { id: true },
    });
    if (!requirementSet) throw new BadRequestException('No existe un conjunto de requisitos publicado para este tipo de matrícula y periodo.');

    return tx.enrollmentRequest.create({
      data: {
        requestKind: 'RATIFICATION',
        studentId: dto.studentId,
        submittedByUserId,
        vacancyId: vacancy.id,
        gradeId: vacancy.gradeId,
        periodId: vacancy.periodId,
        requirementSetId: requirementSet.id,
        status: 'PENDIENTE',
      },
      select: {
        id: true, requestKind: true, studentId: true, submittedByUserId: true, vacancyId: true, gradeId: true,
        periodId: true, requirementSetId: true, status: true, createdAt: true,
      },
    });
  }
}
