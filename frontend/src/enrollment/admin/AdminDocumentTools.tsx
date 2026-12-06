import type { AdminEnrollmentRequestDetail } from '../../services/enrollment-catalog';
import { AdminDocumentActions } from './AdminDocumentActions';

type AdminDocument = AdminEnrollmentRequestDetail['documents'][number];

export function AdminDocumentTools({ requestId, requestStatus, documents, requirements = [], historicalClassificationPending = false, onUpdated }: {
  requestId: string;
  requestStatus: string;
  documents: AdminDocument[];
  requirements?: NonNullable<AdminEnrollmentRequestDetail['requirementSet']>['items'];
  historicalClassificationPending?: boolean;
  onUpdated: () => Promise<void>;
}) {
  return <section className="mt-4 rounded-xl border border-blue-100 bg-blue-50/40 p-4">
    <h3 className="font-semibold text-slate-800">Acceso temporal y revisión documental</h3>
    <p className="mt-1 text-xs text-slate-600">La descarga usa una URL temporal de cinco minutos. No se exponen claves de almacenamiento.</p>
    {!documents.length && <p className="mt-3 text-sm text-slate-600">No hay archivos registrados para esta solicitud.</p>}
    <ul className="mt-3 space-y-3">{documents.map((doc) => <li key={doc.id} className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="flex flex-wrap justify-between gap-2 text-sm"><span>{doc.requirementSetItemId ? 'Documento asociado a un requisito' : doc.category ?? 'Complementario'} · versión {doc.version}{doc.isCurrentVersion ? ' (vigente)' : ' (histórica)'}</span><strong>{doc.reviewStatus === 'PENDING_REVIEW' ? 'Pendiente de revisión' : doc.reviewStatus === 'APPROVED' ? 'Aprobado' : 'Observado'}</strong></div>
      <p className="mt-1 text-xs text-slate-600">Archivo {doc.availabilityStatus === 'AVAILABLE' ? 'disponible según última comprobación' : doc.availabilityStatus === 'MISSING' ? 'no disponible según última comprobación' : 'con disponibilidad desconocida'}; {doc.contentType ?? 'MIME desconocido'}; {doc.sizeBytes === null ? 'tamaño desconocido' : `${doc.sizeBytes} bytes`}.</p>
      <AdminDocumentActions
        requestId={requestId}
        documentId={doc.id}
        contentType={doc.contentType}
        canReview={requestStatus !== 'APROBADA' && requestStatus !== 'RECHAZADA' && doc.availabilityStatus === 'AVAILABLE'
          && !(requirements.find((item) => item.id === doc.requirementSetItemId)?.code === 'DISABILITY_EVIDENCE' && !doc.evidenceTypeCode)}
        isDisabilityEvidence={requirements.find((item) => item.id === doc.requirementSetItemId)?.code === 'DISABILITY_EVIDENCE'}
        evidenceTypeCode={doc.evidenceTypeCode}
        evidenceTypeOptions={doc.requirementSetItemId ? requirements.find((item) => item.id === doc.requirementSetItemId)?.disabilityEvidenceTypes : undefined}
        canReviewHistorical={requestStatus === 'APROBADA' && historicalClassificationPending
          && requirements.find((item) => item.id === doc.requirementSetItemId)?.code === 'DISABILITY_EVIDENCE'
          && !doc.evidenceTypeCode && doc.isCurrentVersion && doc.confirmedAt !== null && doc.availabilityStatus === 'AVAILABLE'}
        historicalEvidenceTypeOptions={doc.requirementSetItemId ? requirements.find((item) => item.id === doc.requirementSetItemId)?.historicalEvidenceCompatibility : undefined}
        onUpdated={onUpdated}
      />
    </li>)}</ul>
  </section>;
}
