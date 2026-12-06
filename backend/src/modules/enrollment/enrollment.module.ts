import { Module } from '@nestjs/common';
import { PrismaModule } from '../../shared/infrastructure/prisma.module.js';

import { GetEnrollmentTypesUseCase } from './application/get-enrollment-types.use-case.js';
import { GetAcademicCatalogUseCase } from './application/get-academic-catalog.use-case.js';
import { CreateSectionUseCase } from './application/create-section.use-case.js';
import { GetSectionsUseCase } from './application/get-sections.use-case.js';
import { CreateVacancyUseCase } from './application/create-vacancy.use-case.js';
import { UpdateVacancyCapacityUseCase } from './application/update-vacancy-capacity.use-case.js';
import { GetVacanciesUseCase } from './application/get-vacancies.use-case.js';
import { CreateEnrollmentRequestUseCase } from './application/create-enrollment-request.use-case.js';
import { CreateNewStudentEnrollmentRequestUseCase } from './application/create-new-student-enrollment-request.use-case.js';
import { CreateTransferEnrollmentRequestUseCase } from './application/create-transfer-enrollment-request.use-case.js';
import { CreateEnrollmentRequestAssessmentUseCase } from './application/create-enrollment-request-assessment.use-case.js';
import { GetHistoricalDisabilityClassificationsUseCase } from './application/get-historical-disability-classifications.use-case.js';
import { ClassifyHistoricalDisabilityUseCase } from './application/classify-historical-disability.use-case.js';
import { GetDisabilityPriorityPolicyUseCase } from './application/get-disability-priority-policy.use-case.js';
import { ActivateDisabilityPriorityPolicyUseCase } from './application/activate-disability-priority-policy.use-case.js';
import { GetEnrollmentRequestsUseCase } from './application/get-enrollment-requests.use-case.js';
import { GetOwnEnrollmentRequestUseCase } from './application/get-own-enrollment-request.use-case.js';
import { GetOwnEnrollmentRequestsUseCase } from './application/get-own-enrollment-requests.use-case.js';
import { StartReviewUseCase } from './application/start-review.use-case.js';
import { GetEnrollmentRequestByIdUseCase } from './application/get-enrollment-request-by-id.use-case.js';

import {
  ENROLLMENT_CATALOG_REPOSITORY,
} from './domain/enrollment-catalog.repository.js';

import { PrismaEnrollmentCatalogRepository } from './infrastructure/prisma-enrollment-catalog.repository.js';
import { EnrollmentCatalogController } from './presentation/enrollment-catalog.controller.js';
import { ObserveEnrollmentRequestUseCase } from './application/observe-enrollment-request.use-case.js';
import { ResubmitEnrollmentRequestUseCase } from './application/resubmit-enrollment-request.use-case.js';
import { ApproveEnrollmentRequestUseCase } from './application/approve-enrollment-request.use-case.js';
import { RejectEnrollmentRequestUseCase } from './application/reject-enrollment-request.use-case.js';
import { CreateDocumentUploadIntentUseCase } from './application/create-document-upload-intent.use-case.js';
import { ConfirmDocumentUploadUseCase } from './application/confirm-document-upload.use-case.js';
import { GetEnrollmentRequestDocumentsUseCase } from './application/get-enrollment-request-documents.use-case.js';
import { CreateDocumentDownloadUrlUseCase } from './application/create-document-download-url.use-case.js';
import { ReviewRequestDocumentUseCase } from './application/review-request-document.use-case.js';
import { ReviewHistoricalDocumentEvidenceUseCase } from './application/review-historical-document-evidence.use-case.js';
import { SupabaseDocumentStorageAdapter } from './infrastructure/supabase-document-storage.adapter.js';
import { SupabaseAuthModule } from '../../shared/infrastructure/auth/supabase-auth.module.js';
import {
  RedisCatalogCacheAdapter,
  catalogCacheProvider,
  redisCatalogCacheProvider,
} from './infrastructure/redis-catalog-cache.adapter.js';

@Module({
  imports: [PrismaModule, SupabaseAuthModule],
  controllers: [EnrollmentCatalogController],
  providers: [
    PrismaEnrollmentCatalogRepository,
    RedisCatalogCacheAdapter,
    redisCatalogCacheProvider,
    catalogCacheProvider,
    {
      provide: ENROLLMENT_CATALOG_REPOSITORY,
      useExisting: PrismaEnrollmentCatalogRepository,
    },
    GetEnrollmentTypesUseCase,
    GetAcademicCatalogUseCase,
    CreateSectionUseCase,
    GetSectionsUseCase,
    CreateVacancyUseCase,
    UpdateVacancyCapacityUseCase,
    GetVacanciesUseCase,
    CreateEnrollmentRequestUseCase,
    CreateNewStudentEnrollmentRequestUseCase,
    CreateTransferEnrollmentRequestUseCase,
    CreateEnrollmentRequestAssessmentUseCase,
    GetHistoricalDisabilityClassificationsUseCase,
    ClassifyHistoricalDisabilityUseCase,
    GetDisabilityPriorityPolicyUseCase,
    ActivateDisabilityPriorityPolicyUseCase,
    GetEnrollmentRequestsUseCase,
    GetOwnEnrollmentRequestUseCase,
    GetOwnEnrollmentRequestsUseCase,
    StartReviewUseCase,
    ObserveEnrollmentRequestUseCase,
    ResubmitEnrollmentRequestUseCase,
    ApproveEnrollmentRequestUseCase,
    RejectEnrollmentRequestUseCase,
    GetEnrollmentRequestByIdUseCase,
    SupabaseDocumentStorageAdapter,
    CreateDocumentUploadIntentUseCase,
    ConfirmDocumentUploadUseCase,
    GetEnrollmentRequestDocumentsUseCase,
    CreateDocumentDownloadUrlUseCase,
    ReviewRequestDocumentUseCase,
    ReviewHistoricalDocumentEvidenceUseCase,
  ],
})
export class EnrollmentModule {}
