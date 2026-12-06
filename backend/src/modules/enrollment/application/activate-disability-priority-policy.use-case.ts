import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';

@Injectable()
export class ActivateDisabilityPriorityPolicyUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(periodId: string, adminUserId: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
      const admin = await tx.userRole.findFirst({ where: { userId: adminUserId, role: { code: 'ADMINISTRADOR' } }, select: { userId: true } });
      if (!admin) throw new ForbiddenException('Se requiere el rol ADMINISTRADOR.');
      const periods = await tx.$queryRaw<Array<{ id: string; academicYear: number }>>(Prisma.sql`
        SELECT "id"::text AS "id", "academic_year" AS "academicYear"
        FROM "ACADEMIC_PERIOD" WHERE "id" = ${periodId}::uuid FOR UPDATE
      `);
      const period = periods[0];
      if (!period) throw new NotFoundException('El periodo académico no existe.');
      if (period.academicYear !== 2027) throw new BadRequestException('El límite de discapacidad está definido para el periodo 2027.');
      const policy = await tx.disabilityPriorityPolicy.findUnique({ where: { periodId } });
      if (!policy) throw new ConflictException('La política del periodo no está inicializada por la migración.');
      if (policy.enabled) throw new ConflictException('El límite ya está activado y no puede modificarse.');
      const unclassifiedCount = await tx.enrollment.count({ where: { periodId, disabilityPriorityEligible: null } });
      if (unclassifiedCount > 0) {
        throw new ConflictException({ code: 'DISABILITY_CLASSIFICATION_PENDING', message: 'No se puede activar el límite mientras existan matrículas sin clasificar.', unclassifiedCount });
      }
      const overLimit = await tx.$queryRaw<Array<{ count: number }>>(Prisma.sql`
        SELECT count(*)::integer AS count FROM (
          SELECT v."section_id" FROM "ENROLLMENT" e
          JOIN "VACANCY" v ON v."id" = e."vacancy_id" AND v."period_id" = e."period_id"
          WHERE e."period_id" = ${periodId}::uuid AND e."disability_priority_eligible" IS TRUE
          GROUP BY v."section_id" HAVING count(*) > 2
        ) over_limit
      `);
      if ((overLimit[0]?.count ?? 0) > 0) {
        throw new ConflictException({ code: 'DISABILITY_CLASSROOM_LIMIT_ALREADY_EXCEEDED', message: 'No se puede activar el límite: hay aulas que ya superan dos matrículas clasificadas.' });
      }
      const updated = await tx.disabilityPriorityPolicy.updateMany({
        where: { periodId, enabled: false },
        data: { enabled: true, enabledAt: new Date(), enabledByUserId: adminUserId },
      });
      if (updated.count !== 1) throw new ConflictException('La política cambió concurrentemente; vuelva a consultar su estado.');
      return { periodId, enabled: true, enabledByUserId: adminUserId };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      const dbError = error as { code?: unknown; meta?: { code?: unknown } };
      const code = dbError.meta?.code ?? dbError.code;
      if (code === 'P2034' || code === '40001') {
        throw new ConflictException({ code: 'DISABILITY_POLICY_CONCURRENT_CHANGE', message: 'La política o las clasificaciones cambiaron concurrentemente. Vuelva a consultar el periodo.' });
      }
      throw error;
    }
  }
}
