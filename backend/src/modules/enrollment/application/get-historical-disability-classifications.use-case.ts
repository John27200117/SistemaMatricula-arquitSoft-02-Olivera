import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';

@Injectable()
export class GetHistoricalDisabilityClassificationsUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(periodId: string) {
    const period = await this.prisma.academicPeriod.findUnique({ where: { id: periodId }, select: { id: true, academicYear: true } });
    if (!period) throw new NotFoundException('El periodo académico no existe.');
    if (period.academicYear !== 2027) throw new BadRequestException('La clasificación histórica solo está habilitada para el periodo 2027.');
    return this.prisma.enrollment.findMany({
      where: { periodId, disabilityPriorityEligible: null, request: { status: 'APROBADA' } },
      select: {
        id: true, requestId: true, approvedAt: true,
        request: { select: { requestKind: true, createdAt: true } },
        student: { select: { id: true, givenNames: true, paternalSurname: true, maternalSurname: true } },
        grade: { select: { displayName: true } },
        vacancy: { select: { section: { select: { displayName: true } } } },
      },
      orderBy: { approvedAt: 'asc' },
    });
  }
}
