import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';

@Injectable()
export class GetOwnEnrollmentRequestsUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(guardianUserId: string) {
    const requests = await this.prisma.enrollmentRequest.findMany({
      where: { submittedByUserId: guardianUserId },
      select: {
        id: true,
        requestKind: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        student: {
          select: { givenNames: true, paternalSurname: true, maternalSurname: true },
        },
        applicant: {
          select: { submittedData: true },
        },
        academicPeriod: {
          select: { academicYear: true },
        },
        vacancy: {
          select: {
            grade: {
              select: {
                displayName: true,
                educationLevel: { select: { displayName: true } },
              },
            },
            section: { select: { displayName: true } },
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

    return requests.map((request) => ({
      id: request.id,
      requestKind: request.requestKind,
      status: request.status,
      createdAt: request.createdAt,
      updatedAt: request.updatedAt,
      student: request.student ? { name: getStudentName(request.student) } : null,
      applicant: request.applicant
        ? { name: getApplicantName(request.applicant.submittedData) }
        : null,
      academicYear: request.academicPeriod.academicYear,
      educationLevelName: request.vacancy.grade.educationLevel.displayName,
      gradeName: request.vacancy.grade.displayName,
      sectionName: request.vacancy.section.displayName,
    }));
  }
}

function getApplicantName(value: unknown): string | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  return joinName(data.givenNames, data.paternalSurname, data.maternalSurname);
}

function getStudentName(student: {
  givenNames: string | null;
  paternalSurname: string | null;
  maternalSurname: string | null;
}): string | null {
  return joinName(student.givenNames, student.paternalSurname, student.maternalSurname);
}

function joinName(...parts: unknown[]): string | null {
  const name = parts
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .map((part) => part.trim())
    .join(' ');
  return name || null;
}
