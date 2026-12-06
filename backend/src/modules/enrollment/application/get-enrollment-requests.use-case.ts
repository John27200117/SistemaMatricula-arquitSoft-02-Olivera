import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';

@Injectable()
export class GetEnrollmentRequestsUseCase {
  constructor(private readonly prisma: PrismaService) {}

  execute() {
    return this.prisma.enrollmentRequest.findMany({
      select: {
        id: true,
        requestKind: true,
        studentId: true,
        submittedByUserId: true,
        vacancyId: true,
        gradeId: true,
        transferOriginInstitution: true,
        periodId: true,
        requirementSetId: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        student: {
          select: { givenNames: true, paternalSurname: true, maternalSurname: true },
        },
        applicant: {
          select: { submittedData: true },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    }).then((requests) => requests.map((request) => ({
      ...request,
      applicant: request.applicant
        ? { name: getApplicantName(request.applicant.submittedData) }
        : null,
    })));
  }
}

function getApplicantName(value: unknown): string | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  const parts = ['givenNames', 'paternalSurname', 'maternalSurname']
    .map((key) => data[key])
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .map((part) => part.trim());
  return parts.length > 0 ? parts.join(' ') : null;
}
