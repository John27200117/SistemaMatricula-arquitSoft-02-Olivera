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
        vacancyId: true,
        gradeId: true,
        transferOriginInstitution: true,
        requirementSetId: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        applicant: {
          select: { submittedData: true },
        },
        requirementSet: {
          select: {
            items: {
              select: {
                id: true, code: true, name: true, description: true, isRequired: true, displayOrder: true,
                disabilityEvidenceTypes: { select: { evidenceTypeCode: true, evidenceType: { select: { displayName: true } } } },
              },
              orderBy: { displayOrder: 'asc' },
            },
          },
        },
        reviews: {
          // Expose only the actions relevant to the apoderado's correction
          // cycle. Administrative actor IDs and unrelated internal actions stay private.
          where: { action: { in: ['OBSERVADA', 'SUBSANADA'] } },
          select: { action: true, comment: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
        },
        enrollment: {
          select: {
            id: true,
            approvedAt: true,
            vacancy: { select: { id: true, periodId: true, gradeId: true, sectionId: true } },
          },
        },
      },
    });

    if (!request) throw new NotFoundException('La solicitud no existe.');
    return request;
  }
}
