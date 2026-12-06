import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../../services/api';
import {
  classifyHistoricalDisability,
  fetchAdminEnrollmentRequest,
  fetchDisabilityPriorityPolicy,
  fetchHistoricalDisabilityClassifications,
  type AdminEnrollmentRequestDetail,
  type DisabilityPriorityPolicyStatus,
  type HistoricalDisabilityClassificationItem,
} from '../../services/enrollment-catalog';

type PeriodOption = { id: string; academicYear: number };
type Result = 'CONFIRMED' | 'NOT_CONFIRMED';

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Fecha no disponible' : date.toLocaleString('es-PE');
}

function personName(item: HistoricalDisabilityClassificationItem): string {
  return [item.student.givenNames, item.student.paternalSurname, item.student.maternalSurname]
    .filter((part): part is string => Boolean(part?.trim()))
    .map((part) => part.trim())
    .join(' ') || 'Nombre no disponible';
}

function apiErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return 'No se pudo conectar con el backend. Comprueba la conexión e inténtalo nuevamente.';
  if (error.status === 401) return 'La sesión venció o no se pudo validar. Inicia sesión nuevamente.';
  if (error.status === 403) return 'Tu cuenta no tiene permiso para esta operación administrativa.';
  if (error.status === 404) return 'El periodo, matrícula o expediente ya no está disponible.';
  if (error.status === 409) {
    const code = error.body && typeof error.body === 'object' && 'code' in error.body ? String(error.body.code) : '';
    if (code === 'HISTORICAL_DISABILITY_EVIDENCE_NOT_APPROVED') return 'La evidencia no cumple las condiciones de vigencia, disponibilidad, revisión y compatibilidad del backend.';
    if (code === 'HISTORICAL_DISABILITY_ALREADY_CLASSIFIED') return 'La matrícula ya tiene una clasificación definitiva. Actualiza la bandeja.';
    if (code === 'HISTORICAL_DISABILITY_CONCURRENT_CHANGE') return 'La clasificación cambió durante la operación. Actualiza la bandeja antes de continuar.';
    if (code === 'DISABILITY_CLASSIFICATION_PENDING') return 'La política no puede activarse mientras existan matrículas pendientes de clasificación.';
    return 'El estado cambió o existe una incompatibilidad. Actualiza los datos antes de continuar.';
  }
  if (error.status === 400 || error.status === 422) return error.message || 'Los datos no cumplen las validaciones del backend.';
  if (error.status >= 500) return 'El servidor encontró un error inesperado. No se reintentó la operación.';
  return `No se pudo completar la consulta (HTTP ${error.status}).`;
}

function resultCode(error: unknown): string | null {
  if (!(error instanceof ApiError) || !error.body || typeof error.body !== 'object' || !('code' in error.body)) return null;
  return String(error.body.code);
}

function latest<T extends { createdAt: string }>(items: T[]): T | null {
  return [...items].sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())[0] ?? null;
}

export function AdminHistoricalDisabilityClassificationsPanel({
  periods,
  periodsLoading = false,
  periodsError = null,
  onOpenRequest,
}: {
  periods: PeriodOption[];
  periodsLoading?: boolean;
  periodsError?: string | null;
  onOpenRequest: (requestId: string) => void;
}) {
  const [chosenPeriodId, setChosenPeriodId] = useState('');
  const [items, setItems] = useState<HistoricalDisabilityClassificationItem[]>([]);
  const [policy, setPolicy] = useState<DisabilityPriorityPolicyStatus | null>(null);
  const period2027 = periods.find((period) => period.academicYear === 2027);
  const periodId = chosenPeriodId || period2027?.id || '';
  const [loading, setLoading] = useState(Boolean(period2027));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminEnrollmentRequestDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [result, setResult] = useState<Result>('NOT_CONFIRMED');
  const [evidenceDocumentId, setEvidenceDocumentId] = useState('');
  const [evidenceReviewed, setEvidenceReviewed] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);

  useEffect(() => {
    if (!periodId) return;
    let active = true;
    const load = async () => {
      await Promise.resolve();
      if (!active) return;
      setLoading(true);
      setLoadError(null);
      try {
        const [pending, policyStatus] = await Promise.all([
          fetchHistoricalDisabilityClassifications(periodId),
          fetchDisabilityPriorityPolicy(periodId),
        ]);
        if (!active) return;
        setItems(pending);
        setPolicy(policyStatus);
        setSelectedId((current) => pending.some((item) => item.id === current) ? current : null);
      } catch (error) {
        if (active) setLoadError(apiErrorMessage(error));
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [periodId, reloadKey]);

  const selected = items.find((item) => item.id === selectedId) ?? null;
  const selectedRequestId = selected?.requestId;
  useEffect(() => {
    if (!selectedRequestId) return;
    let active = true;
    const loadDetail = async () => {
      await Promise.resolve();
      if (!active) return;
      setDetail(null);
      setDetailLoading(true);
      setDetailError(null);
      try {
        const request = await fetchAdminEnrollmentRequest(selectedRequestId);
        if (active) setDetail(request);
      } catch (error) {
        if (active) setDetailError(apiErrorMessage(error));
      } finally {
        if (active) setDetailLoading(false);
      }
    };
    void loadDetail();
    return () => { active = false; };
  }, [selectedRequestId]);

  const evidenceDocuments = useMemo(() => {
    if (!detail?.requirementSet) return [];
    const disabilityItemIds = new Set(detail.requirementSet.items.filter((item) => item.code === 'DISABILITY_EVIDENCE').map((item) => item.id));
    return detail.documents.filter((document) => document.requirementSetItemId && disabilityItemIds.has(document.requirementSetItemId));
  }, [detail]);

  const selectableEvidence = useMemo(() => evidenceDocuments.filter((document) => {
    const currentReview = latest(document.historicalEvidenceReviews ?? []);
    const requirement = detail?.requirementSet?.items.find((item) => item.id === document.requirementSetItemId);
    return document.isCurrentVersion
      && document.confirmedAt !== null
      && document.availabilityStatus === 'AVAILABLE'
      && document.evidenceTypeCode == null
      && currentReview?.decision === 'APPROVED'
      && Boolean(currentReview?.evidenceTypeCode && requirement?.historicalEvidenceCompatibility?.some((entry) => entry.evidenceTypeCode === currentReview.evidenceTypeCode));
  }), [detail, evidenceDocuments]);

  function retry() {
    setSuccess(null);
    setLoadError(null);
    setLoading(true);
    setReloadKey((current) => current + 1);
  }

  function requestConfirmation() {
    setSubmitError(null);
    if (!selected || !evidenceReviewed.trim() || evidenceReviewed.length > 1000) {
      setSubmitError('Ingresa un resumen de evidencia de hasta 1000 caracteres.');
      return;
    }
    if (result === 'CONFIRMED' && !selectableEvidence.some((document) => document.id === evidenceDocumentId)) {
      setSubmitError('Selecciona una evidencia disponible, vigente, aprobada y compatible. El backend volverá a validar todas las condiciones.');
      return;
    }
    setConfirming(true);
  }

  async function submitClassification() {
    if (submitLock.current || !selected) return;
    submitLock.current = true;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const response = await classifyHistoricalDisability(selected.id, {
        result,
        evidenceReviewed: evidenceReviewed.trim(),
        ...(result === 'CONFIRMED' ? { evidenceDocumentId } : {}),
      });
      setSuccess(response.disabilityPriorityEligible
        ? 'Clasificación confirmada. La evaluación quedó registrada en el historial administrativo.'
        : 'Clasificación registrada como no confirmada. La matrícula quedó clasificada sin prioridad.');
      setConfirming(false);
      setSelectedId(null);
      setEvidenceReviewed('');
      setEvidenceDocumentId('');
      setReloadKey((current) => current + 1);
    } catch (error) {
      const code = resultCode(error);
      setSubmitError(code ? `${apiErrorMessage(error)} Código: ${code}.` : apiErrorMessage(error));
      setConfirming(false);
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  }

  return (
    <section className="space-y-5" aria-live="polite">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div><p className="text-xs font-bold uppercase tracking-wide text-indigo-800">Administración · Matrícula 2027</p><h2 className="mt-2 text-xl font-bold text-slate-900">Clasificación histórica de discapacidad</h2><p className="mt-2 max-w-3xl text-sm text-slate-600">Permite revisar matrículas aprobadas aún sin clasificar. La revisión documental y la clasificación son decisiones distintas; cada operación se valida en el backend.</p></div>
          <button type="button" onClick={retry} disabled={loading || periodsLoading || !periodId} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Actualizar</button>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-semibold text-slate-700">Periodo académico
            <select aria-label="Periodo académico" value={periodId} onChange={(event) => { setChosenPeriodId(event.target.value); setLoading(true); setSelectedId(null); setSuccess(null); }} disabled={periodsLoading || !periods.some((period) => period.academicYear === 2027)} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal disabled:bg-slate-50">
              <option value="">Selecciona el periodo 2027</option>
              {periods.filter((period) => period.academicYear === 2027).map((period) => <option key={period.id} value={period.id}>Año académico {period.academicYear}</option>)}
            </select>
          </label>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm" aria-label="Estado de política de prioridad">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Política del periodo</p>
            {loading ? <p className="mt-1 text-slate-600">Consultando estado…</p> : policy ? <>
              <p className={`mt-1 font-semibold ${policy.enabled ? 'text-emerald-800' : 'text-amber-800'}`}>{policy.enabled ? 'Límite habilitado' : 'Límite deshabilitado'}</p>
              <p className="mt-1 text-xs text-slate-600">Pendientes de clasificación: {policy.unclassifiedCount} · Aulas sobre el límite: {policy.overLimitClassrooms}</p>
              {!policy.enabled && <p className="mt-1 text-xs text-slate-500">La consulta es informativa; esta pantalla no activa la política.</p>}
            </> : <p className="mt-1 text-slate-600">Estado no disponible.</p>}
          </div>
        </div>
        {periodsError && <p role="alert" className="mt-3 text-sm text-rose-700">{periodsError}</p>}
      </header>

      {success && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">{success}</p>}
      {loadError && <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"><p role="alert">{loadError}</p><button type="button" onClick={retry} className="mt-2 font-semibold underline">Reintentar consulta</button></div>}
      {loading && <p role="status" className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">Cargando matrículas pendientes…</p>}
      {!periodsLoading && !periodsError && !period2027 && <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">El catálogo no contiene un periodo académico 2027.</p>}
      {!loading && !loadError && periodId && items.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 bg-white p-7 text-center text-sm text-slate-600">No hay matrículas históricas pendientes de clasificación para este periodo.</p>}

      {!loading && !loadError && items.length > 0 && <div className="grid gap-4 xl:grid-cols-[minmax(18rem,0.8fr)_minmax(0,1.2fr)]">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5" aria-label="Matrículas pendientes">
          <h3 className="font-bold text-slate-900">Pendientes · {items.length}</h3>
          <ul className="mt-3 space-y-2">
            {items.map((item) => <li key={item.id}>
              <button type="button" onClick={() => { setSelectedId(item.id); setDetail(null); setDetailLoading(true); setResult('NOT_CONFIRMED'); setEvidenceReviewed(''); setEvidenceDocumentId(''); setSubmitError(null); setConfirming(false); setSuccess(null); }} aria-pressed={selectedId === item.id} className={`w-full rounded-xl border p-3 text-left transition ${selectedId === item.id ? 'border-indigo-400 bg-indigo-50' : 'border-slate-200 hover:bg-slate-50'}`}>
                <span className="block font-semibold text-slate-900">{personName(item)}</span><span className="mt-1 block text-xs text-slate-600">{item.grade.displayName} · Sección {item.vacancy.section.displayName}</span><span className="mt-1 block text-xs text-slate-500">Aprobada: {formatDate(item.approvedAt)}</span><span className="mt-1 block break-all font-mono text-[10px] text-slate-500">Matrícula {item.id}</span>
              </button>
            </li>)}
          </ul>
        </section>

        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5" aria-label="Detalle de clasificación">
          {!selected && <p className="py-8 text-center text-sm text-slate-500">Selecciona una matrícula para revisar sus evidencias y registrar una clasificación.</p>}
          {selected && <>
            <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-bold text-slate-900">Expediente para clasificación</h3><p className="mt-1 text-sm text-slate-600">{personName(selected)} · {selected.grade.displayName} · Sección {selected.vacancy.section.displayName}</p><p className="mt-1 break-all font-mono text-xs text-slate-500">Solicitud {selected.requestId}</p></div><button type="button" onClick={() => onOpenRequest(selected.requestId)} className="rounded-lg border border-indigo-200 px-3 py-2 text-sm font-semibold text-indigo-900 hover:bg-indigo-50">Abrir expediente administrativo</button></div>
            {detailLoading && <p role="status" className="text-sm text-slate-600">Cargando documentos e historial…</p>}
            {detailError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{detailError}</p>}
            {detail && <div className="space-y-3">
              <h4 className="text-sm font-semibold text-slate-800">Evidencias y revisiones documentales</h4>
              {evidenceDocuments.length === 0 && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">El expediente no contiene documentos asociados a DISABILITY_EVIDENCE.</p>}
              {evidenceDocuments.map((document) => {
                const review = latest(document.historicalEvidenceReviews ?? []);
                const item = detail.requirementSet?.items.find((candidate) => candidate.id === document.requirementSetItemId);
                const compatibleCodes = item?.historicalEvidenceCompatibility?.map((entry) => entry.evidenceType.displayName) ?? [];
                return <article key={document.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="flex flex-wrap justify-between gap-2"><h5 className="font-semibold text-slate-900">{item?.name ?? 'Evidencia documental'}</h5><span className="text-xs text-slate-600">Versión {document.version}{document.isCurrentVersion ? ' · vigente' : ' · histórica'}</span></div>
                  <p className="mt-1 text-xs text-slate-600">Archivo: {document.availabilityStatus === 'AVAILABLE' ? 'disponible' : document.availabilityStatus === 'MISSING' ? 'no disponible' : 'disponibilidad desconocida'} · {document.confirmedAt ? 'confirmado' : 'sin confirmar'}</p>
                  <p className="mt-1 text-xs text-slate-600">Última revisión histórica: {review ? `${review.decision === 'APPROVED' ? 'Aprobada' : 'Observada'} · ${review.evidenceType.displayName} · ${formatDate(review.createdAt)}` : 'Sin revisión histórica'}</p>
                  {review && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">Justificación: {review.justification} · Revisor: {review.reviewerUserId}</p>}
                  <p className="mt-1 text-xs text-indigo-800">Alternativas autorizadas para el conjunto: {compatibleCodes.length ? compatibleCodes.join(', ') : 'Ninguna devuelta por el expediente'}</p>
                  {document.reviews.map((ordinaryReview) => <p key={ordinaryReview.id} className="mt-1 text-xs text-slate-600">Revisión documental {ordinaryReview.decision === 'APPROVED' ? 'aprobada' : 'observada'}: {ordinaryReview.comment || 'Sin comentario'} · {formatDate(ordinaryReview.createdAt)}</p>)}
                </article>;
              })}
            </div>}

            <form onSubmit={(event) => { event.preventDefault(); requestConfirmation(); }} className="space-y-3 border-t border-slate-200 pt-4">
              <h4 className="font-semibold text-slate-900">Clasificación administrativa definitiva</h4>
              <fieldset disabled={submitting || detailLoading || !detail} className="space-y-3 disabled:opacity-70"><legend className="text-sm text-slate-600">Resultado</legend>
                <div className="flex flex-wrap gap-4 text-sm"><label className="inline-flex items-center gap-2"><input type="radio" name="historical-result" checked={result === 'NOT_CONFIRMED'} onChange={() => { setResult('NOT_CONFIRMED'); setEvidenceDocumentId(''); }} />No confirmada</label><label className="inline-flex items-center gap-2"><input type="radio" name="historical-result" checked={result === 'CONFIRMED'} onChange={() => { setResult('CONFIRMED'); if (!selectableEvidence.some((document) => document.id === evidenceDocumentId)) setEvidenceDocumentId(''); }} />Confirmada</label></div>
                {result === 'CONFIRMED' && <label className="block text-sm font-medium text-slate-700">Documento histórico revisado
                  <select aria-label="Documento histórico revisado" value={evidenceDocumentId} onChange={(event) => setEvidenceDocumentId(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm">
                    <option value="">Selecciona evidencia aprobada</option>
                    {selectableEvidence.map((document) => <option key={document.id} value={document.id}>Versión {document.version} · {detail?.requirementSet?.items.find((item) => item.id === document.requirementSetItemId)?.name}</option>)}
                  </select>
                  {selectableEvidence.length === 0 && <span className="mt-1 block text-xs text-amber-800">No hay evidencia elegible en el expediente. Abre el expediente para revisar o corregir documentos; el backend decide la validez.</span>}
                </label>}
                <label className="block text-sm font-medium text-slate-700">Resumen de evidencia revisada
                  <textarea value={evidenceReviewed} onChange={(event) => setEvidenceReviewed(event.target.value)} required minLength={1} maxLength={1000} rows={3} className="mt-1 block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" aria-describedby="historical-evidence-note" />
                </label>
                <p id="historical-evidence-note" className="text-xs text-slate-500">No incluyas enlaces ni datos personales innecesarios. La clasificación no modifica la solicitud aprobada ni la evidencia documental.</p>
              </fieldset>
              {submitError && <p role="alert" className="text-sm text-rose-800">{submitError}</p>}
              <button type="submit" disabled={submitting || detailLoading || !detail || !evidenceReviewed.trim() || (result === 'CONFIRMED' && !evidenceDocumentId)} className="rounded-lg bg-indigo-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-50">Revisar y clasificar</button>
              {confirming && <div role="dialog" aria-modal="true" aria-labelledby="classification-confirm-title" className="rounded-xl border border-indigo-200 bg-indigo-50 p-4">
                <h5 id="classification-confirm-title" className="font-semibold text-indigo-950">Confirmar clasificación definitiva</h5><p className="mt-1 text-sm text-indigo-900">{result === 'CONFIRMED' ? 'La matrícula quedará clasificada con prioridad de discapacidad.' : 'La matrícula quedará clasificada sin prioridad de discapacidad.'} Esta decisión administrativa quedará en el historial.</p>
                <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => setConfirming(false)} disabled={submitting} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold">Cancelar</button><button type="button" onClick={() => void submitClassification()} disabled={submitting} className="rounded-lg bg-indigo-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{submitting ? 'Registrando…' : 'Confirmar clasificación'}</button></div>
              </div>}
            </form>
          </>}
        </section>
      </div>}
    </section>
  );
}
