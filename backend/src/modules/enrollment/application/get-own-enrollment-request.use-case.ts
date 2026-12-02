import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';

@Injectable()
export class GetOwnEnrollmentRequestUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(requestId: string, guardianUserId: string) {
    const request = await this.prisma.enrollmentRequest.findFirst({
      where: {
        id: requestId,
        submittedByUserId: guardianUserId,
      },
      select: {
        id: true,
        requestKind: true,
        studentId: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        applicant: {
          select: { submittedData: true },
        },
        reviews: {
          where: { action: 'OBSERVADA' },
          select: { comment: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!request) throw new NotFoundException('La solicitud no existe.');
    return request;
  }
}
