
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
        gradeId: true,
        transferOriginInstitution: true,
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
            evidenceTypeCode: true,
            evidenceType: { select: { displayName: true } },
            category: true,
            version: true,
            versionSeriesId: true,
            supersedesDocumentId: true,
            contentType: true,
            sizeBytes: true,
            availabilityStatus: true,
            availabilityCheckedAt: true,
            confirmedAt: true,
            uploadedByUserId: true,
            uploadedAt: true,
            reviews: {
              select: {
                id: true, reviewerUserId: true, decision: true, verifiedEvidenceTypeCode: true,
                verifiedEvidenceType: { select: { displayName: true } }, comment: true, createdAt: true,
              },
              orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            },
            historicalEvidenceReviews: {
              select: {
                id: true, evidenceTypeCode: true, decision: true, justification: true,
                reviewerUserId: true, createdAt: true,
                evidenceType: { select: { displayName: true } },
              },
              orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            },
            nextVersion: { select: { id: true } },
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
        assessments: {
          select: {
            assessmentType: true,
            classificationScope: true,
            criterionCode: true,
            result: true,
            evidenceReviewed: true,
            requirementSetItemId: true,
            evidenceDocumentId: true,
            reviewerUserId: true,
            createdAt: true,
          },
          orderBy: { assessmentSequence: 'asc' },
        },
        enrollment: {
          select: {
            id: true,
            approvedAt: true,
            disabilityPriorityEligible: true,
            vacancy: {
              select: {
                id: true,
                periodId: true,
                gradeId: true,
                sectionId: true,
                grade: { select: { displayName: true } },
                section: { select: { displayName: true } },
              },
            },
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
            items: {
              select: {
                id: true,
                code: true,
                name: true,
                description: true,
                isRequired: true,
                displayOrder: true,
                applicabilityMode: true,
                verificationMode: true,
                disabilityEvidenceTypes: { select: { evidenceTypeCode: true, evidenceType: { select: { displayName: true } } } },
                historicalEvidenceCompatibility: { select: { evidenceTypeCode: true, evidenceType: { select: { displayName: true } } } },
              },
              orderBy: { displayOrder: 'asc' },
            },
          },
        },
      },
    });

    if (!request) {
      throw new NotFoundException('La solicitud no existe.');
    }

    const registeredItemIds = new Set(
      request.documents
        .filter((document) =>
          document.requirementSetId === request.requirementSetId &&
          document.requirementSetItemId !== null,
        )
        .map((document) => document.requirementSetItemId as string),
    );

    return {
      ...request,
      documents: request.documents.map((document) => ({
        id: document.id,
        requirementSetId: document.requirementSetId,
        requirementSetItemId: document.requirementSetItemId,
        evidenceTypeCode: document.evidenceTypeCode,
        evidenceType: document.evidenceType,
        category: document.category,
        version: document.version,
        versionSeriesId: document.versionSeriesId,
        supersedesDocumentId: document.supersedesDocumentId,
        contentType: document.contentType,
        sizeBytes: document.sizeBytes === null ? null : Number(document.sizeBytes),
        availabilityStatus: document.availabilityStatus,
        availabilityCheckedAt: document.availabilityCheckedAt,
        confirmedAt: document.confirmedAt,
        uploadedByUserId: document.uploadedByUserId,
        uploadedAt: document.uploadedAt,
        isCurrentVersion: document.nextVersion === null,
        reviewStatus: document.reviews?.at(-1)?.decision ?? 'PENDING_REVIEW',
        reviews: document.reviews ?? [],
        historicalEvidenceReviews: document.historicalEvidenceReviews ?? [],
      })),
      requirementSet: request.requirementSet
        ? {
            ...request.requirementSet,
            items: request.requirementSet.items.map((item) => ({
              ...item,
              hasDocumentRecord: registeredItemIds.has(item.id),
            })),
          }
        : null,
    };
  }
}
