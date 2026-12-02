
import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';

@Injectable()
export class GetEnrollmentRequestByIdUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(requestId: string) {
    const request = await this.prisma.enrollmentRequest.findUnique({
      where: { id: requestId },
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
        updatedAt: true,
        student: {
          select: {
            id: true,
            givenNames: true,
            paternalSurname: true,
            maternalSurname: true,
            documentType: true,
            documentNumber: true,
            birthDate: true,
            sex: true,
            birthPlace: true,
            department: true,
            province: true,
            district: true,
            address: true,
          },
        },
        applicant: {
          select: {
            id: true,
            submittedData: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        documents: {
          select: {
            id: true,
            requirementSetId: true,
            requirementSetItemId: true,
            storageKey: true,
            category: true,
            version: true,
            uploadedAt: true,
          },
          orderBy: { uploadedAt: 'asc' },
        },
        reviews: {
          select: {
            id: true,
            actorUserId: true,
            action: true,
            comment: true,
            createdAt: true,
          },
          orderBy: {
            createdAt: 'asc',
          },
        },
        enrollment: {
          select: {
            id: true,
            approvedAt: true,
          },
        },
        vacancy: {
          select: {
            id: true,
            capacity: true,
            occupiedCount: true,
            grade: { select: { id: true, displayName: true } },
            section: { select: { id: true, displayName: true } },
          },
        },
        academicPeriod: {
          select: { id: true, academicYear: true },
        },
        requirementSet: {
          select: {
            id: true,
            enrollmentTypeLabelSnapshot: true,
            versionNo: true,
            status: true,
          },
        },
      },
    });

    if (!request) {
      throw new NotFoundException('La solicitud no existe.');
    }

    return request;
  }
}
