import { apiFetch, ApiError } from './api';

/** Shape returned by GET /api/v1/enrollment-types. */
export interface EnrollmentType {
  id: string;
  code: string;
  displayName: string;
}

/** Shape returned by GET /api/v1/vacancies (including derived availability). */
export interface Vacancy {
  id: string;
  periodId: string;
  academicYear: number;
  educationLevelId: string;
  educationLevelName: string;
  gradeId: string;
  gradeName: string;
  sectionId: string;
  sectionName: string;
  capacity: number;
  occupiedCount: number;
  availableCount: number;
  hasAvailability: boolean;
  updatedAt: string;
}

export interface ApplicantIdentityDocument {
  documentType?: string;
  documentNumber?: string;
}

export interface ApplicantDisabilityDeclaration {
  declared?: boolean;
  supportingDocumentTypes?: string[];
}

/** Mirrors NewStudentApplicantDto; its fields remain optional as in the backend DTO. */
export interface NewStudentApplicant {
  givenNames?: string;
  paternalSurname?: string;
  maternalSurname?: string;
  documentType?: string;
  documentNumber?: string;
  birthDate?: string;
  sex?: string;
  birthPlace?: string;
  department?: string;
  province?: string;
  district?: string;
  address?: string;
  identityDocuments?: ApplicantIdentityDocument[];
  disability?: ApplicantDisabilityDeclaration;
}

export interface CreateNewStudentEnrollmentRequest {
  vacancyId: string;
  enrollmentTypeId: string;
  applicant: NewStudentApplicant;
}

export interface CreatedEnrollmentRequest {
  id: string;
  requestKind: 'NEW_STUDENT';
  studentId: null;
  submittedByUserId: string;
  vacancyId: string;
  periodId: string;
  requirementSetId: string;
  status: string;
  createdAt: string;
}

export interface OwnEnrollmentRequest {
  id: string;
  requestKind: string | null;
  studentId: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  requirementSetId: string;
  applicant: { submittedData: unknown } | null;
  requirementSet: { items: { id: string; code?: string | null; name: string; description: string | null; isRequired: boolean; displayOrder: number; disabilityEvidenceTypes?: { evidenceTypeCode: DisabilityEvidenceTypeCode; evidenceType: { displayName: string } }[] }[] } | null;
  reviews: { action: 'OBSERVADA' | 'SUBSANADA'; comment: string | null; createdAt: string }[];
}

export interface OwnEnrollmentRequestSummary {
  id: string;
  requestKind: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  student: { name: string | null } | null;
  applicant: { name: string | null } | null;
  academicYear: number;
  educationLevelName: string;
  gradeName: string;
  sectionName: string;
}

export interface ResubmittedEnrollmentRequest {
  requestId: string;
  previousStatus: string;
  currentStatus: string;
  review: { id: string; action: string; comment: string | null; createdAt: string };
}

/** Shape returned by GET /api/v1/enrollment-requests for administrators. */
export interface AdminEnrollmentRequestSummary {
  id: string;
  requestKind: string | null;
  studentId: string | null;
  submittedByUserId: string;
  vacancyId: string;
  periodId: string;
  requirementSetId: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  student: {
    givenNames: string | null;
    paternalSurname: string | null;
    maternalSurname: string | null;
  } | null;
  applicant: { name: string | null } | null;
}

export interface AdminEnrollmentRequestDetail {
  id: string;
  requestKind: string | null;
  studentId: string | null;
  transferOriginInstitution?: string | null;
  submittedByUserId: string;
  vacancyId: string;
  periodId: string;
  requirementSetId: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  student: {
    id: string;
    givenNames: string | null;
    paternalSurname: string | null;
    maternalSurname: string | null;
    documentType: string | null;
    documentNumber: string | null;
    birthDate: string | null;
    sex: string | null;
    birthPlace: string | null;
    department: string | null;
    province: string | null;
    district: string | null;
    address: string | null;
  } | null;
  applicant: {
    id: string;
    submittedData: unknown;
    createdAt: string;
    updatedAt: string;
  } | null;
  documents: {
    id: string;
    requirementSetId: string;
    requirementSetItemId: string | null;
    evidenceTypeCode?: DisabilityEvidenceTypeCode | null;
    evidenceType?: { displayName: string } | null;
    category: string | null;
    version: number;
    isCurrentVersion: boolean;
    contentType: string | null;
    sizeBytes: number | null;
    availabilityStatus: 'UNKNOWN' | 'AVAILABLE' | 'MISSING';
    availabilityCheckedAt: string | null;
    confirmedAt: string | null;
    uploadedByUserId: string | null;
    uploadedAt: string;
    reviewStatus: 'PENDING_REVIEW' | 'APPROVED' | 'OBSERVED';
    reviews: { id: string; reviewerUserId: string; decision: 'APPROVED' | 'OBSERVED'; verifiedEvidenceTypeCode?: DisabilityEvidenceTypeCode | null; verifiedEvidenceType?: { displayName: string } | null; comment: string | null; createdAt: string }[];
    historicalEvidenceReviews?: { id: string; evidenceTypeCode: DisabilityEvidenceTypeCode; evidenceType: { displayName: string }; decision: 'APPROVED' | 'OBSERVED'; justification: string; reviewerUserId: string; createdAt: string }[];
  }[];
  reviews: {
    id: string;
    actorUserId: string;
    action: string;
    comment: string | null;
    createdAt: string;
  }[];
  enrollment: { id: string; approvedAt: string; disabilityPriorityEligible: boolean | null } | null;
  vacancy: {
    id: string;
    capacity: number;
    occupiedCount: number;
    grade: { id: string; displayName: string };
    section: { id: string; displayName: string };
  };
  academicPeriod: { id: string; academicYear: number };
  requirementSet: {
    id: string;
    enrollmentTypeLabelSnapshot: string;
    versionNo: number;
    status: string;
    items: {
      id: string;
      code?: string | null;
      name: string;
      description: string | null;
      isRequired: boolean;
      displayOrder: number;
      hasDocumentRecord: boolean;
      disabilityEvidenceTypes?: { evidenceTypeCode: DisabilityEvidenceTypeCode; evidenceType: { displayName: string } }[];
      historicalEvidenceCompatibility?: { evidenceTypeCode: DisabilityEvidenceTypeCode; evidenceType: { displayName: string } }[];
    }[];
  } | null;
}

export interface HistoricalDisabilityClassificationItem {
  id: string;
  requestId: string;
  approvedAt: string;
  request: { requestKind: string | null; createdAt: string };
  student: { id: string; givenNames: string | null; paternalSurname: string | null; maternalSurname: string | null };
  grade: { displayName: string };
  vacancy: { section: { displayName: string } };
}

export interface DisabilityPriorityPolicyStatus {
  periodId: string;
  academicYear: number;
  enabled: boolean;
  unclassifiedCount: number;
  overLimitClassrooms: number;
  canActivate: boolean;
}

export interface HistoricalDisabilityClassificationResult {
  enrollmentId: string;
  disabilityPriorityEligible: boolean;
  assessment: {
    id: string;
    requestId: string;
    assessmentType: string;
    criterionCode: string;
    result: 'CONFIRMED' | 'NOT_CONFIRMED';
    evidenceDocumentId: string | null;
    reviewerUserId: string;
    createdAt: string;
  };
}

export function fetchHistoricalDisabilityClassifications(periodId: string): Promise<HistoricalDisabilityClassificationItem[]> {
  const query = new URLSearchParams({ periodId });
  return apiFetch<HistoricalDisabilityClassificationItem[]>(`/enrollments/historical-disability-classifications?${query.toString()}`, { auth: 'required' });
}

export function fetchDisabilityPriorityPolicy(periodId: string): Promise<DisabilityPriorityPolicyStatus> {
  return apiFetch<DisabilityPriorityPolicyStatus>(`/academic-periods/${encodeURIComponent(periodId)}/disability-priority-policy`, { auth: 'required' });
}

export function classifyHistoricalDisability(
  enrollmentId: string,
  body: { result: 'CONFIRMED' | 'NOT_CONFIRMED'; evidenceReviewed: string; evidenceDocumentId?: string },
): Promise<HistoricalDisabilityClassificationResult> {
  return apiFetch<HistoricalDisabilityClassificationResult>(`/enrollments/${encodeURIComponent(enrollmentId)}/disability-classification`, {
    method: 'POST', auth: 'required', body: JSON.stringify(body),
  });
}

export interface AdminReviewActionResult {
  requestId: string;
  previousStatus: string;
  currentStatus: string;
  review: {
    id: string;
    requestId: string;
    actorUserId: string;
    action: string;
    comment: string | null;
    createdAt: string;
  };
}

export interface AdminApprovalResult {
  requestId: string;
  previousStatus: string;
  currentStatus: string;
  enrollment: { id: string; approvedAt: string };
  student?: { id: string };
  vacancy?: {
    id: string;
    previousOccupiedCount: number;
    currentOccupiedCount: number;
    capacity: number;
  };
  review: AdminReviewActionResult['review'];
}

export interface AdminRejectionResult {
  requestId: string;
  previousStatus: string;
  currentStatus: string;
  review: AdminReviewActionResult['review'];
}

export function fetchAdminEnrollmentRequests(): Promise<AdminEnrollmentRequestSummary[]> {
  return apiFetch<AdminEnrollmentRequestSummary[]>('/enrollment-requests', { auth: 'required' });
}

export function fetchAdminEnrollmentRequest(requestId: string): Promise<AdminEnrollmentRequestDetail> {
  return apiFetch<AdminEnrollmentRequestDetail>(`/enrollment-requests/${encodeURIComponent(requestId)}`, { auth: 'required' });
}

export function startAdminEnrollmentRequestReview(requestId: string): Promise<AdminReviewActionResult> {
  return apiFetch<AdminReviewActionResult>(`/enrollment-requests/${encodeURIComponent(requestId)}/start-review`, {
    method: 'POST',
    auth: 'required',
  });
}

export function observeAdminEnrollmentRequest(requestId: string, comment: string): Promise<AdminReviewActionResult> {
  return apiFetch<AdminReviewActionResult>(`/enrollment-requests/${encodeURIComponent(requestId)}/observe`, {
    method: 'POST',
    auth: 'required',
    body: JSON.stringify({ comment }),
  });
}

export function approveAdminEnrollmentRequest(
  requestId: string,
  approval: { documentType?: string; documentNumber?: string } = {},
): Promise<AdminApprovalResult> {
  return apiFetch<AdminApprovalResult>(`/enrollment-requests/${encodeURIComponent(requestId)}/approve`, {
    method: 'POST',
    auth: 'required',
    body: JSON.stringify(approval),
  });
}

export function rejectAdminEnrollmentRequest(requestId: string, comment: string): Promise<AdminRejectionResult> {
  return apiFetch<AdminRejectionResult>(`/enrollment-requests/${encodeURIComponent(requestId)}/reject`, {
    method: 'POST',
    auth: 'required',
    body: JSON.stringify({ comment }),
  });
}

export function fetchEnrollmentTypes(): Promise<EnrollmentType[]> {
  return apiFetch<EnrollmentType[]>('/enrollment-types');
}

export function fetchVacancies(): Promise<Vacancy[]> {
  return apiFetch<Vacancy[]>('/vacancies');
}

export async function createNewStudentEnrollmentRequest(
  request: CreateNewStudentEnrollmentRequest,
  idempotencyKey: string,
): Promise<{ request: CreatedEnrollmentRequest; status: number }> {
  let responseStatus: number | undefined;
  const created = await apiFetch<CreatedEnrollmentRequest>('/enrollment-requests/new-student', {
    method: 'POST',
    auth: 'required',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(request),
    onResponse: (response) => { responseStatus = response.status; },
  });
  if (responseStatus !== 201) {
    throw new ApiError(
      responseStatus ?? 0,
      'El servidor no confirmó la creación con HTTP 201.',
      { expectedStatus: 201, receivedStatus: responseStatus ?? null },
    );
  }
  return { request: created, status: responseStatus };
}

export function fetchOwnEnrollmentRequest(requestId: string): Promise<OwnEnrollmentRequest> {
  return apiFetch<OwnEnrollmentRequest>(`/enrollment-requests/${encodeURIComponent(requestId)}/mine`, {
    auth: 'required',
  });
}

export function fetchOwnEnrollmentRequests(): Promise<OwnEnrollmentRequestSummary[]> {
  return apiFetch<OwnEnrollmentRequestSummary[]>('/enrollment-requests/mine', { auth: 'required' });
}

export function resubmitOwnEnrollmentRequest(
  requestId: string,
  applicant?: NewStudentApplicant,
): Promise<ResubmittedEnrollmentRequest> {
  return apiFetch<ResubmittedEnrollmentRequest>(
    `/enrollment-requests/${encodeURIComponent(requestId)}/resubmit`,
    {
      method: 'POST',
      auth: 'required',
      body: JSON.stringify(applicant === undefined ? {} : { applicant }),
    },
  );
}

export interface EnrollmentRequestDocument {
  id: string;
  requirementSetItemId: string | null;
  evidenceTypeCode?: DisabilityEvidenceTypeCode | null;
  category: string | null;
  version: number;
  isCurrentVersion: boolean;
  contentType: string | null;
  sizeBytes: number | null;
  availabilityStatus: 'UNKNOWN' | 'AVAILABLE' | 'MISSING';
  availabilityCheckedAt: string | null;
  confirmedAt: string | null;
  registeredAt: string;
  reviewStatus: 'PENDING_REVIEW' | 'APPROVED' | 'OBSERVED';
  reviews: { reviewerUserId?: string; decision: 'APPROVED' | 'OBSERVED'; comment: string | null; createdAt: string }[];
}

export interface DocumentUploadIntentRequest {
  fileExtension: 'pdf' | 'jpg' | 'jpeg' | 'png';
  contentType: 'application/pdf' | 'image/jpeg' | 'image/png';
  sizeBytes: number;
  requirementSetItemId?: string;
  evidenceTypeCode?: DisabilityEvidenceTypeCode;
  category?: string;
  replacesDocumentId?: string;
}

export const DISABILITY_EVIDENCE_TYPES = [
  'IPRESS_DISABILITY_CERTIFICATE',
  'AUTHORIZED_HEALTH_CERTIFICATE',
  'CONADIS_DISABILITY_CARD',
] as const;
export type DisabilityEvidenceTypeCode = (typeof DISABILITY_EVIDENCE_TYPES)[number];
export type DocumentUploadOptions = Pick<DocumentUploadIntentRequest, 'requirementSetItemId' | 'evidenceTypeCode' | 'category' | 'replacesDocumentId'>;

const MAX_DOCUMENT_UPLOAD_BYTES = 10 * 1024 * 1024;
const MIME_BY_EXTENSION: Record<string, DocumentUploadIntentRequest['contentType']> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
};

export interface DocumentUploadIntentResponse {
  uploadIntentId: string;
  uploadUrl: string;
  expiresAt: string;
}

export function fetchEnrollmentRequestDocuments(requestId: string): Promise<EnrollmentRequestDocument[]> {
  return apiFetch<EnrollmentRequestDocument[]>(`/enrollment-requests/${encodeURIComponent(requestId)}/documents`, { auth: 'required' });
}

export function createDocumentUploadIntent(requestId: string, file: File, options: DocumentUploadOptions = {}): Promise<DocumentUploadIntentResponse> {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const contentType = MIME_BY_EXTENSION[extension];
  if (!contentType || file.type !== contentType) {
    throw new ApiError(400, 'La extensión y el tipo de archivo no coinciden con los formatos permitidos.', null);
  }
  if (!Number.isSafeInteger(file.size) || file.size < 1 || file.size > MAX_DOCUMENT_UPLOAD_BYTES) {
    throw new ApiError(400, 'El archivo debe tener un tamaño entre 1 byte y 10 MiB.', null);
  }
  const body: DocumentUploadIntentRequest = {
    fileExtension: extension as DocumentUploadIntentRequest['fileExtension'],
    contentType,
    sizeBytes: file.size,
    ...options,
  };
  return apiFetch<DocumentUploadIntentResponse>(`/enrollment-requests/${encodeURIComponent(requestId)}/documents/upload-intents`, {
    method: 'POST', auth: 'required', body: JSON.stringify(body),
  });
}

export async function uploadDocumentToSignedUrl(uploadUrl: string, file: File): Promise<void> {
  const response = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': file.type,
      'Cache-Control': 'max-age=0',
    },
    body: file,
  });
  if (!response.ok) throw new ApiError(response.status, 'No se pudo cargar el archivo al almacenamiento.', null);
}

export function confirmDocumentUpload(requestId: string, intentId: string): Promise<EnrollmentRequestDocument> {
  return apiFetch<EnrollmentRequestDocument>(
    `/enrollment-requests/${encodeURIComponent(requestId)}/documents/upload-intents/${encodeURIComponent(intentId)}/confirm`,
    { method: 'POST', auth: 'required' },
  );
}

export function createDocumentDownloadUrl(requestId: string, documentId: string): Promise<{ downloadUrl: string; expiresInSeconds: 300 }> {
  return apiFetch<{ downloadUrl: string; expiresInSeconds: 300 }>(`/enrollment-requests/${encodeURIComponent(requestId)}/documents/${encodeURIComponent(documentId)}/download-url`, {
    method: 'POST', auth: 'required',
  });
}

export function reviewRequestDocument(
  requestId: string,
  documentId: string,
  body: { decision: 'APPROVED' | 'OBSERVED'; comment?: string; verifiedEvidenceTypeCode?: DisabilityEvidenceTypeCode },
): Promise<{ id: string; requestDocumentId: string; reviewerUserId: string; decision: 'APPROVED' | 'OBSERVED'; comment: string | null; createdAt: string }> {
  return apiFetch(`/enrollment-requests/${encodeURIComponent(requestId)}/documents/${encodeURIComponent(documentId)}/reviews`, {
    method: 'POST', auth: 'required', body: JSON.stringify(body),
  });
}

export function reviewHistoricalDocumentEvidence(
  requestId: string,
  documentId: string,
  body: { decision: 'APPROVED' | 'OBSERVED'; evidenceTypeCode: DisabilityEvidenceTypeCode; justification: string },
): Promise<{ id: string; requestDocumentId: string; evidenceTypeCode: DisabilityEvidenceTypeCode; decision: 'APPROVED' | 'OBSERVED'; justification: string; reviewerUserId: string; createdAt: string }> {
  return apiFetch(`/enrollment-requests/${encodeURIComponent(requestId)}/documents/${encodeURIComponent(documentId)}/historical-evidence-reviews`, {
    method: 'POST', auth: 'required', body: JSON.stringify(body),
  });
}
