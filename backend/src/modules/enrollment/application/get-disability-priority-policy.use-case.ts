import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';

@Injectable()
export class GetDisabilityPriorityPolicyUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(periodId: string) {
    const period = await this.prisma.academicPeriod.findUnique({ where: { id: periodId }, select: { id: true, academicYear: true } });
    if (!period) throw new NotFoundException('El periodo académico no existe.');
    if (period.academicYear !== 2027) throw new BadRequestException('El límite de discapacidad está definido para el periodo 2027.');
    const [policy, unclassifiedCount, overLimit] = await Promise.all([
      this.prisma.disabilityPriorityPolicy.findUnique({ where: { periodId } }),
      this.prisma.enrollment.count({ where: { periodId, disabilityPriorityEligible: null } }),
      this.prisma.$queryRaw<Array<{ count: number }>>`
        SELECT count(*)::integer AS count FROM (
          SELECT v."section_id" FROM "ENROLLMENT" e
          JOIN "VACANCY" v ON v."id" = e."vacancy_id" AND v."period_id" = e."period_id"
          WHERE e."period_id" = ${periodId}::uuid AND e."disability_priority_eligible" IS TRUE
          GROUP BY v."section_id" HAVING count(*) > 2
        ) over_limit
      `,
    ]);
    if (!policy) throw new ConflictException('La política del periodo no está inicializada por la migración.');
    const overLimitClassrooms = overLimit[0]?.count ?? 0;
    return { periodId, academicYear: period.academicYear, enabled: policy.enabled, unclassifiedCount, overLimitClassrooms, canActivate: !policy.enabled && unclassifiedCount === 0 && overLimitClassrooms === 0 };
  }
}
