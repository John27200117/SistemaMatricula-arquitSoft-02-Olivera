import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../services/api';
import {
  confirmDocumentUpload,
  createDocumentDownloadUrl,
  createDocumentUploadIntent,
  fetchEnrollmentRequestDocuments,
  uploadDocumentToSignedUrl,
  type EnrollmentRequestDocument,
  type DisabilityEvidenceTypeCode,
} from '../services/enrollment-catalog';

interface RequirementOption {
  id: string;
  code?: string | null;
  name: string;
  isRequired: boolean;
  disabilityEvidenceTypes?: { evidenceTypeCode: DisabilityEvidenceTypeCode; evidenceType: { displayName: string } }[];
}
interface PendingConfirmation { uploadIntentId: string; fileName: string; uploaded: boolean }
const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPTED_MIME = new Set(['application/pdf', 'image/jpeg', 'image/png']);

function apiMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Tu sesión venció. Inicia sesión nuevamente.';
    if (error.status === 403 || error.status === 404) return 'No tienes acceso a estos documentos.';
    if (error.status === 409) return error.message;
  }
  return 'No se pudo completar la operación documental. Puedes volver a intentarlo.';
}

function fileSizeLabel(sizeBytes: number | null): string {
  if (sizeBytes === null) return 'No informado';
  if (sizeBytes < 1024) return `${sizeBytes} bytes`;
  const megabytes = sizeBytes / (1024 * 1024);
  if (megabytes >= 1) {
    return `${new Intl.NumberFormat('es-PE', { maximumFractionDigits: 1 }).format(megabytes)} MB`;
  }
  return `${new Intl.NumberFormat('es-PE', { maximumFractionDigits: 1 }).format(sizeBytes / 1024)} KB`;
}

function reviewLabel(status: EnrollmentRequestDocument['reviewStatus']): string {
  if (status === 'APPROVED') return 'Aprobado';
  if (status === 'OBSERVED') return 'Observado';
  return 'Pendiente de revisión';
}

function reviewBadgeClass(status: EnrollmentRequestDocument['reviewStatus']): string {
  if (status === 'APPROVED') return 'bg-emerald-100 text-emerald-800';
  if (status === 'OBSERVED') return 'bg-amber-100 text-amber-900';
  return 'bg-slate-100 text-slate-700';
}

function availabilityLabel(status: EnrollmentRequestDocument['availabilityStatus']): string {
  if (status === 'AVAILABLE') return 'Disponible';
  if (status === 'MISSING') return 'No disponible';
  return 'Disponibilidad desconocida';
}

function availabilityBadgeClass(status: EnrollmentRequestDocument['availabilityStatus']): string {
  if (status === 'AVAILABLE') return 'bg-emerald-50 text-emerald-800';
  if (status === 'MISSING') return 'bg-rose-50 text-rose-800';
  return 'bg-slate-100 text-slate-700';
}

export function RequestDocumentsPanel({ requestId, requestStatus, requirements }: {
  requestId: string;
  requestStatus: string;
  requirements: RequirementOption[];
}) {
  const [documents, setDocuments] = useState<EnrollmentRequestDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [itemId, setItemId] = useState('');
  const [evidenceTypeCode, setEvidenceTypeCode] = useState<DisabilityEvidenceTypeCode | ''>('');
  const [category, setCategory] = useState('');
  const [replaceId, setReplaceId] = useState('');
  const [pending, setPending] = useState<PendingConfirmation | null>(null);
  const canUpload = requestStatus === 'PENDIENTE' || requestStatus === 'OBSERVADA';
  const selectedRequirement = requirements.find((requirement) => requirement.id === itemId);
  const needsDisabilityAlternative = selectedRequirement?.code === 'DISABILITY_EVIDENCE';

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setDocuments(await fetchEnrollmentRequestDocuments(requestId));
      setError(null);
    } catch (cause) {
      setError(apiMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    const task = window.setTimeout(() => { void reload(); }, 0);
    return () => window.clearTimeout(task);
  }, [reload]);

  async function upload() {
    if (!file) { setError('Selecciona un archivo.'); return; }
    const extension = file.name.split('.').pop()?.toLowerCase();
    if (!['pdf', 'jpg', 'jpeg', 'png'].includes(extension ?? '') || !ACCEPTED_MIME.has(file.type)) {
      setError('Selecciona un archivo PDF, JPG, JPEG o PNG válido.');
      return;
    }
    if (file.size < 1 || file.size > MAX_BYTES) {
      setError('El archivo debe tener un tamaño entre 1 byte y 10 MB.');
      return;
    }
    if (needsDisabilityAlternative && !(selectedRequirement.disabilityEvidenceTypes ?? []).some((type) => type.evidenceTypeCode === evidenceTypeCode)) {
      setError('Selecciona una alternativa documental autorizada para acreditar discapacidad.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const intent = await createDocumentUploadIntent(requestId, file, {
        ...(itemId ? { requirementSetItemId: itemId } : {}),
        ...(needsDisabilityAlternative && evidenceTypeCode ? { evidenceTypeCode } : {}),
        ...(!itemId && category.trim() ? { category: category.trim() } : {}),
        ...(replaceId ? { replacesDocumentId: replaceId } : {}),
      });
      setPending({ uploadIntentId: intent.uploadIntentId, fileName: file.name, uploaded: false });
      await uploadDocumentToSignedUrl(intent.uploadUrl, file);
      setPending({ uploadIntentId: intent.uploadIntentId, fileName: file.name, uploaded: true });
      await confirmDocumentUpload(requestId, intent.uploadIntentId);
      setPending(null);
      setFile(null);
      setReplaceId('');
      setCategory('');
      await reload();
    } catch (cause) {
      setError(apiMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function retryConfirmation() {
    if (!pending?.uploaded) return;
    setBusy(true);
    setError(null);
    try {
      await confirmDocumentUpload(requestId, pending.uploadIntentId);
      setPending(null);
      setFile(null);
      setReplaceId('');
      setCategory('');
      await reload();
    } catch (cause) {
      setError(apiMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function download(documentId: string) {
    setBusy(true);
    setError(null);
    try {
      const { downloadUrl } = await createDocumentDownloadUrl(requestId, documentId);
      window.location.assign(downloadUrl);
    } catch (cause) {
      setError(apiMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
    <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-800">Expediente digital</p>
        <h3 className="mt-1 text-lg font-semibold text-slate-900">Documentos de la solicitud</h3>
      </div>
      <p className="text-xs text-slate-500">Los documentos complementarios no reemplazan requisitos.</p>
    </div>
    <p className="mt-2 text-sm text-slate-600">Las versiones anteriores se conservan y no pueden eliminarse desde esta vista.</p>

    {loading
      ? <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-600" role="status">Cargando documentos…</p>
      : documents.length === 0 && !error
        ? <p className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">Todavía no hay documentos registrados.</p>
        : documents.length > 0
          ? <ul className="mt-4 space-y-4">
            {documents.map((doc) => {
              const requirementName = requirements.find((requirement) => requirement.id === doc.requirementSetItemId)?.name;
              const title = requirementName
                ?? (doc.requirementSetItemId ? 'Documento asociado a un requisito' : doc.category ?? 'Documento complementario');

              return <li key={doc.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-col gap-4 bg-gradient-to-r from-blue-50 to-white p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
                  <div className="flex min-w-0 items-start gap-3">
                    <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-900 text-xs font-bold tracking-wide text-white">
                      {doc.contentType === 'application/pdf' ? 'PDF' : doc.contentType === 'image/png' ? 'PNG' : doc.contentType === 'image/jpeg' ? 'IMG' : 'DOC'}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold uppercase tracking-wide text-blue-800">{requirementName ? 'Requisito asociado' : 'Documento registrado'}</p>
                      <h4 className="mt-1 break-words font-semibold text-slate-900">{title}</h4>
                      <p className="mt-1 text-sm text-slate-600">Versión {doc.version} · {doc.isCurrentVersion ? 'vigente' : 'histórica'}</p>
                    </div>
                  </div>
                  <span className={`inline-flex w-fit items-center rounded-full px-3 py-1 text-xs font-semibold ${reviewBadgeClass(doc.reviewStatus)}`}>
                    {reviewLabel(doc.reviewStatus)}
                  </span>
                </div>

                <div className="grid gap-3 border-t border-slate-100 p-4 sm:grid-cols-3 sm:p-5">
                  <div>
                    <p className="text-xs font-medium text-slate-500">Tipo de archivo</p>
                    <p className="mt-1 break-all text-sm font-medium text-slate-800">{doc.contentType ?? 'No informado'}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500">Tamaño</p>
                    <p className="mt-1 text-sm font-medium text-slate-800">{fileSizeLabel(doc.sizeBytes)}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500">Disponibilidad del archivo</p>
                    <span className={`mt-1 inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${availabilityBadgeClass(doc.availabilityStatus)}`}>
                      {availabilityLabel(doc.availabilityStatus)}
                    </span>
                  </div>
                </div>

                {doc.reviews.length > 0 && <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-3 sm:px-5">
                  {doc.reviews.map((review, index) => <p key={`${review.createdAt}-${index}`} className="text-sm text-slate-700">
                    <span className="font-medium">{review.decision === 'OBSERVED' ? 'Observación administrativa' : 'Revisión administrativa'}:</span>{' '}
                    {review.comment ?? 'Sin comentario'} <span className="text-xs text-slate-500">· {new Date(review.createdAt).toLocaleString()}</span>
                  </p>)}
                </div>}

                <div className="flex flex-wrap gap-2 border-t border-slate-100 p-4 sm:px-5">
                  <button type="button" disabled={busy} onClick={() => void download(doc.id)} className="rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">
                    {doc.availabilityStatus === 'AVAILABLE' ? 'Descargar documento' : 'Comprobar y descargar'}
                  </button>
                  {canUpload && doc.isCurrentVersion && <button type="button" disabled={busy} onClick={() => { setReplaceId(doc.id); setItemId(doc.requirementSetItemId ?? ''); setEvidenceTypeCode(doc.evidenceTypeCode ?? ''); setCategory(doc.category ?? ''); setError(null); }} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Crear nueva versión</button>}
                </div>
              </li>;
            })}
          </ul>
          : null}

    {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

    {canUpload && <div className="mt-5 space-y-3 border-t border-slate-100 pt-4">
      <h4 className="font-medium text-slate-800">{replaceId ? 'Cargar reemplazo' : 'Agregar documento'}</h4>
      {!replaceId && <>
        <label className="block text-sm text-slate-700">Asociar a requisito (opcional)
          <select value={itemId} onChange={(event) => { setItemId(event.target.value); setEvidenceTypeCode(''); }} className="mt-1 block w-full rounded-lg border px-3 py-2">
            <option value="">Documento complementario</option>
            {requirements.map((requirement) => <option key={requirement.id} value={requirement.id}>{requirement.name}{requirement.isRequired ? ' · obligatorio' : ' · opcional'}</option>)}
          </select>
        </label>
        {!itemId && <label className="block text-sm text-slate-700">Categoría (opcional)<input value={category} maxLength={120} onChange={(event) => setCategory(event.target.value)} className="mt-1 block w-full rounded-lg border px-3 py-2" /></label>}
      </>}
      {needsDisabilityAlternative && <label className="block text-sm text-slate-700">Alternativa documental comprobada
        <select aria-label="Alternativa documental de discapacidad" value={evidenceTypeCode} onChange={(event) => setEvidenceTypeCode(event.target.value as DisabilityEvidenceTypeCode | '')} className="mt-1 block w-full rounded-lg border px-3 py-2">
          <option value="">Selecciona una alternativa</option>
          {(selectedRequirement.disabilityEvidenceTypes ?? []).map((type) => <option key={type.evidenceTypeCode} value={type.evidenceTypeCode}>{type.evidenceType.displayName}</option>)}
        </select>
        {(selectedRequirement.disabilityEvidenceTypes ?? []).length === 0 && <span className="mt-1 block text-xs text-rose-700">Este requisito no tiene alternativas configuradas; consulta con la institución.</span>}
      </label>}
      <label className="block text-sm text-slate-700">Seleccionar archivo
        <input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(event) => setFile(event.target.files?.[0] ?? null)} disabled={busy} className="mt-1 block w-full" />
      </label>
      <p className="text-xs text-slate-500">PDF, JPG, JPEG o PNG; máximo 10 MB. El backend comprobará el archivo real.</p>
      {pending && <p role="status" className="text-sm text-amber-800">La carga se inició para {pending.fileName}. {pending.uploaded ? 'Puedes reintentar la confirmación sin volver a cargar.' : 'Si la carga no terminó, vuelve a seleccionar el archivo.'}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={() => void upload()} disabled={busy || !file || !!pending?.uploaded} className="rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Procesando…' : 'Cargar documento'}</button>
        {pending?.uploaded && <button type="button" onClick={() => void retryConfirmation()} disabled={busy} className="rounded-lg border px-4 py-2 text-sm">Confirmar nuevamente</button>}
        {replaceId && <button type="button" onClick={() => { setReplaceId(''); setFile(null); }} disabled={busy} className="rounded-lg border px-4 py-2 text-sm">Cancelar reemplazo</button>}
      </div>
    </div>}
    {!canUpload && <p className="mt-4 text-xs text-slate-500">La solicitud no admite nuevas cargas en su estado actual.</p>}
  </section>;
}
