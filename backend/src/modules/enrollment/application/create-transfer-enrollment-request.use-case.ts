import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import type { IdempotentOutcome } from './create-enrollment-request.use-case.js';
import type { CreateTransferEnrollmentRequestDto } from '../presentation/dto/create-transfer-enrollment-request.dto.js';

const SCOPE = 'POST:/api/v1/enrollment-requests/transfer';
const KEY_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/;

@Injectable()
export class CreateTransferEnrollmentRequestUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(dto: CreateTransferEnrollmentRequestDto, submittedByUserId: string, idempotencyKey?: string): Promise<IdempotentOutcome> {
    if (!idempotencyKey || !KEY_PATTERN.test(idempotencyKey)) {
      throw new BadRequestException({ code: 'IDEMPOTENCY_KEY_INVALID', message: 'Idempotency-Key es obligatorio y debe tener entre 8 y 128 caracteres permitidos.' });
    }
    if (!dto.transferOriginInstitution.trim()) {
      throw new BadRequestException({ code: 'TRANSFER_ORIGIN_REQUIRED', message: 'La institución de procedencia es obligatoria.' });
    }
    const fingerprint = createHash('sha256').update(JSON.stringify({
      vacancyId: dto.vacancyId.toLowerCase(),
      enrollmentTypeId: dto.enrollmentTypeId.toLowerCase(),
      transferOriginInstitution: dto.transferOriginInstitution.trim(),
      applicant: dto.applicant,
    })).digest('hex');

    return this.prisma.$transaction(async (tx) => {
      const claim = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        INSERT INTO "IDEMPOTENCY_RECORD"
          ("id", "user_id", "operation_scope", "key", "request_fingerprint", "processing_status", "created_at")
        VALUES (gen_random_uuid(), ${submittedByUserId}::uuid, ${SCOPE}, ${idempotencyKey}, ${fingerprint}, 'PROCESSING', NOW())
        ON CONFLICT ("user_id", "operation_scope", "key") DO NOTHING
        RETURNING "id"::text AS "id"
      `);
      if (!claim.length) {
        const saved = await tx.idempotencyRecord.findUnique({
          where: { userId_operationScope_key: { userId: submittedByUserId, operationScope: SCOPE, key: idempotencyKey } },
        });
        if (!saved || saved.requestFingerprint !== fingerprint || saved.processingStatus !== 'COMPLETED' || saved.responseStatus == null || saved.responseBody == null) {
          throw new ConflictException({ code: saved?.requestFingerprint !== fingerprint ? 'IDEMPOTENCY_KEY_REUSED' : 'IDEMPOTENCY_IN_PROGRESS', message: 'No se puede reutilizar la clave de idempotencia para esta operación.' });
        }
        return { status: saved.responseStatus, body: saved.responseBody, replayed: true };
      }
      const recordId = claim[0]!.id;
      try {
        const type = await tx.enrollmentType.findUnique({ where: { id: dto.enrollmentTypeId }, select: { id: true, code: true, isActive: true } });
        if (!type?.isActive || type.code !== 'TRASLADO') {
          throw new BadRequestException({ code: 'ENROLLMENT_TYPE_FLOW_MISMATCH', message: 'Este endpoint solo acepta el tipo TRASLADO activo.' });
        }
        const vacancy = await tx.vacancy.findUnique({ where: { id: dto.vacancyId }, select: { id: true, periodId: true, gradeId: true } });
        if (!vacancy) throw new NotFoundException('La vacante preferida no existe.');
        const set = await tx.requirementSet.findFirst({
          where: { enrollmentTypeId: type.id, academicPeriodId: vacancy.periodId, status: 'PUBLISHED' },
          select: { id: true, items: { select: { id: true } } },
        });
        if (!set || set.items.length === 0) {
          throw new BadRequestException({ code: 'PUBLISHED_REQUIREMENTS_UNAVAILABLE', message: 'No existe un conjunto de requisitos publicado y completo para traslado en el periodo.' });
        }

        const request = await tx.enrollmentRequest.create({
          data: {
            requestKind: 'TRANSFER',
            studentId: null,
            submittedByUserId,
            vacancyId: vacancy.id,
            gradeId: vacancy.gradeId,
            transferOriginInstitution: dto.transferOriginInstitution.trim(),
            periodId: vacancy.periodId,
            requirementSetId: set.id,
            status: 'PENDIENTE',
          },
          select: { id: true, requestKind: true, studentId: true, submittedByUserId: true, vacancyId: true, gradeId: true, transferOriginInstitution: true, periodId: true, requirementSetId: true, status: true, createdAt: true },
        });
        const submittedData = JSON.parse(JSON.stringify(dto.applicant)) as Prisma.InputJsonValue;
        await tx.enrollmentRequestApplicant.create({ data: { requestId: request.id, submittedData } });
        await tx.idempotencyRecord.update({ where: { id: recordId }, data: { processingStatus: 'COMPLETED', responseStatus: 201, responseBody: request as unknown as Prisma.InputJsonValue } });
        return { status: 201, body: request, replayed: false };
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        const body = error.getResponse();
        const normalized = body !== null && typeof body === 'object' ? body : { statusCode: error.getStatus(), message: body };
        await tx.idempotencyRecord.update({ where: { id: recordId }, data: { processingStatus: 'COMPLETED', responseStatus: error.getStatus(), responseBody: normalized as Prisma.InputJsonValue } });
        return { status: error.getStatus(), body: normalized, replayed: false };
      }
    });
  }
}
