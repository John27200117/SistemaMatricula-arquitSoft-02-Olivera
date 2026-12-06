import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../services/api';
import { createDocumentDownloadUrl, reviewHistoricalDocumentEvidence, reviewRequestDocument } from '../../services/enrollment-catalog';
import type { DisabilityEvidenceTypeCode } from '../../services/enrollment-catalog';

type ReviewDecision = 'APPROVED' | 'OBSERVED';
const PREVIEWABLE_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png']);

function message(error: unknown): string {
  if (error instanceof ApiError && error.status === 401) return 'Tu sesión venció. Inicia sesión nuevamente.';
  if (error instanceof ApiError && error.status === 403) return 'No tienes permiso para esta operación.';
  if (error instanceof ApiError && error.status === 404) return 'El documento ya no está disponible.';
  if (error instanceof ApiError && error.status === 409) return error.message;
  return 'No se pudo completar la operación documental.';
}

export function AdminDocumentActions({ requestId, documentId, contentType, canReview, isDisabilityEvidence = false, evidenceTypeCode, evidenceTypeOptions = [], canReviewHistorical = false, historicalEvidenceTypeOptions = [], onUpdated }: {
  requestId: string;
  documentId: string;
  contentType: string | null;
  canReview: boolean;
  isDisabilityEvidence?: boolean;
  evidenceTypeCode?: DisabilityEvidenceTypeCode | null;
  evidenceTypeOptions?: { evidenceTypeCode: DisabilityEvidenceTypeCode; evidenceType: { displayName: string } }[];
  canReviewHistorical?: boolean;
  historicalEvidenceTypeOptions?: { evidenceTypeCode: DisabilityEvidenceTypeCode; evidenceType: { displayName: string } }[];
  onUpdated: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [comment, setComment] = useState('');
  const [verifiedEvidenceTypeCode, setVerifiedEvidenceTypeCode] = useState<DisabilityEvidenceTypeCode | ''>(evidenceTypeCode ?? '');
  const [historicalEvidenceTypeCode, setHistoricalEvidenceTypeCode] = useState<DisabilityEvidenceTypeCode | ''>('');
  const [historicalDecision, setHistoricalDecision] = useState<ReviewDecision | ''>('');
  const [historicalJustification, setHistoricalJustification] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const previewObjectUrl = useRef<string | null>(null);
  const [selectedDecision, setSelectedDecision] = useState<ReviewDecision | null>(null);
  const [confirming, setConfirming] = useState(false);
  const canPreview = contentType !== null && PREVIEWABLE_TYPES.has(contentType);

  function clearPreview() {
    if (previewObjectUrl.current) URL.revokeObjectURL(previewObjectUrl.current);
    previewObjectUrl.current = null;
    setPreviewUrl(null);
  }

  useEffect(() => () => {
    if (previewObjectUrl.current) URL.revokeObjectURL(previewObjectUrl.current);
  }, []);

  async function download() {
    setBusy(true); setError(null);
    try {
      const { downloadUrl } = await createDocumentDownloadUrl(requestId, documentId);
      window.location.assign(downloadUrl);
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }

  async function preview() {
    if (!canPreview || !contentType) return;
    setPreviewLoading(true); setError(null);
    try {
      // Keep the temporary signed URL local to this operation; never persist or log it.
      const { downloadUrl } = await createDocumentDownloadUrl(requestId, documentId);
      const response = await fetch(downloadUrl);
      if (!response.ok) throw new Error('Preview request failed');
      const file = await response.blob();
      const objectUrl = URL.createObjectURL(new Blob([file], { type: contentType }));
      clearPreview();
      previewObjectUrl.current = objectUrl;
      setPreviewUrl(objectUrl);
    } catch {
      setError('No se pudo mostrar la vista previa. Puedes descargar el documento.');
    } finally { setPreviewLoading(false); }
  }

  async function confirmReview() {
    if (!selectedDecision || busy || (isDisabilityEvidence && !evidenceTypeOptions.some((entry) => entry.evidenceTypeCode === verifiedEvidenceTypeCode))) return;
    setBusy(true); setError(null);
    try {
      await reviewRequestDocument(requestId, documentId, {
        decision: selectedDecision,
        ...(isDisabilityEvidence && verifiedEvidenceTypeCode ? { verifiedEvidenceTypeCode } : {}),
        ...(comment.trim() ? { comment: comment.trim() } : {}),
      });
      setConfirming(false);
      setSelectedDecision(null);
      setComment('');
      await onUpdated();
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }

  async function submitHistoricalReview() {
    if (!historicalDecision || !historicalEvidenceTypeCode || !historicalJustification.trim() || busy) return;
    setBusy(true); setError(null);
    try {
      await reviewHistoricalDocumentEvidence(requestId, documentId, {
        decision: historicalDecision,
        evidenceTypeCode: historicalEvidenceTypeCode,
        justification: historicalJustification.trim(),
      });
      setHistoricalDecision(''); setHistoricalEvidenceTypeCode(''); setHistoricalJustification('');
      await onUpdated();
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }

  return <div className="mt-3 space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      {canPreview ? <button type="button" disabled={previewLoading || busy} onClick={() => void preview()} className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-medium text-blue-800 disabled:opacity-50">
        {previewLoading ? 'Preparando vista previa…' : 'Vista previa'}
      </button> : <p className="text-xs text-slate-600">Este formato no admite vista previa; puedes descargarlo.</p>}
      <button type="button" disabled={busy || previewLoading} onClick={() => void download()} className="rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50">Descargar documento</button>
    </div>

    {previewUrl && <div role="dialog" aria-modal="true" aria-label="Vista previa del documento" className="rounded-xl border border-slate-300 bg-slate-50 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className="font-medium text-slate-800">Vista previa</h4>
        <button type="button" onClick={clearPreview} className="rounded-md border border-slate-300 px-3 py-1 text-sm">Cerrar vista previa</button>
      </div>
      {contentType === 'application/pdf'
        ? <iframe title="Vista previa del documento PDF" src={previewUrl} className="h-[65vh] w-full rounded-lg bg-white" />
        : <img src={previewUrl} alt="Vista previa del documento" className="mx-auto max-h-[65vh] max-w-full rounded-lg object-contain" />}
    </div>}

    {canReview && <fieldset disabled={busy} className="rounded-lg border border-slate-200 p-3 disabled:opacity-70">
      <legend className="px-1 text-sm font-semibold text-slate-800">Revisión administrativa</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        <label className="inline-flex items-center gap-2 text-sm"><input type="radio" name={`document-decision-${documentId}`} value="APPROVED" checked={selectedDecision === 'APPROVED'} onChange={() => setSelectedDecision('APPROVED')} />Aprobar documento</label>
        <label className="inline-flex items-center gap-2 text-sm"><input type="radio" name={`document-decision-${documentId}`} value="OBSERVED" checked={selectedDecision === 'OBSERVED'} onChange={() => setSelectedDecision('OBSERVED')} />Observar documento</label>
      </div>
      {isDisabilityEvidence && <label className="mt-3 block text-xs text-slate-600">Alternativa comprobada en el documento
        <select aria-label="Alternativa verificada por administración" value={verifiedEvidenceTypeCode} onChange={(event) => setVerifiedEvidenceTypeCode(event.target.value as DisabilityEvidenceTypeCode | '')} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
          <option value="">Selecciona la alternativa comprobada</option>
          {evidenceTypeOptions.map((entry) => <option key={entry.evidenceTypeCode} value={entry.evidenceTypeCode}>{entry.evidenceType.displayName}</option>)}
        </select>
      </label>}
      <label className="mt-3 block text-xs text-slate-600">Comentario opcional
        <textarea value={comment} onChange={(event) => setComment(event.target.value)} maxLength={2000} rows={2} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
      </label>
      <button type="button" disabled={busy || !selectedDecision || (isDisabilityEvidence && !evidenceTypeOptions.some((entry) => entry.evidenceTypeCode === verifiedEvidenceTypeCode))} onClick={() => setConfirming(true)} className="mt-3 rounded-lg bg-slate-800 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Continuar con revisión</button>
    </fieldset>}

    {canReviewHistorical && <fieldset disabled={busy} className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 disabled:opacity-70">
      <legend className="px-1 text-sm font-semibold text-indigo-900">Verificación de evidencia histórica</legend>
      <p className="mb-3 text-xs text-slate-700">Esta anotación conserva la revisión del documento antiguo y no clasifica la matrícula. La clasificación requiere una acción administrativa posterior.</p>
      <label className="block text-xs text-slate-600">Alternativa comprobada
        <select aria-label="Alternativa histórica comprobada" value={historicalEvidenceTypeCode} onChange={(event) => setHistoricalEvidenceTypeCode(event.target.value as DisabilityEvidenceTypeCode | '')} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
          <option value="">Selecciona la alternativa comprobada</option>
          {historicalEvidenceTypeOptions.map((entry) => <option key={entry.evidenceTypeCode} value={entry.evidenceTypeCode}>{entry.evidenceType.displayName}</option>)}
        </select>
      </label>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
        <label className="inline-flex items-center gap-2 text-sm"><input type="radio" name={`historical-decision-${documentId}`} checked={historicalDecision === 'APPROVED'} onChange={() => setHistoricalDecision('APPROVED')} />Aprobada</label>
        <label className="inline-flex items-center gap-2 text-sm"><input type="radio" name={`historical-decision-${documentId}`} checked={historicalDecision === 'OBSERVED'} onChange={() => setHistoricalDecision('OBSERVED')} />Observada</label>
      </div>
      <label className="mt-3 block text-xs text-slate-600">Justificación
        <textarea value={historicalJustification} onChange={(event) => setHistoricalJustification(event.target.value)} maxLength={1000} rows={2} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
      </label>
      <button type="button" disabled={busy || !historicalDecision || !historicalEvidenceTypeCode || !historicalJustification.trim() || historicalEvidenceTypeOptions.length === 0} onClick={() => void submitHistoricalReview()} className="mt-3 rounded-lg bg-indigo-800 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
        {busy ? 'Guardando…' : 'Registrar revisión histórica'}
      </button>
    </fieldset>}

    {confirming && selectedDecision && <div role="dialog" aria-modal="true" aria-labelledby={`confirm-review-${documentId}`} className="rounded-lg border border-amber-200 bg-amber-50 p-3">
      <h4 id={`confirm-review-${documentId}`} className="font-semibold text-slate-900">Confirmar {selectedDecision === 'APPROVED' ? 'aprobación' : 'observación'}</h4>
      <p className="mt-1 text-sm text-slate-700">Se registrará esta decisión en el historial del documento.</p>
      <div className="mt-3 flex gap-2">
        <button type="button" disabled={busy} onClick={() => void confirmReview()} className="rounded-lg bg-amber-800 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Guardando…' : 'Confirmar decisión'}</button>
        <button type="button" disabled={busy} onClick={() => setConfirming(false)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50">Cancelar</button>
      </div>
    </div>}
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
  </div>;
}
