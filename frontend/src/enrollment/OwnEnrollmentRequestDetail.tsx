import { useEffect, useState } from 'react';
import { ApiError } from '../services/api';
import {
  fetchOwnEnrollmentRequest,
  resubmitOwnEnrollmentRequest,
  type NewStudentApplicant,
  type OwnEnrollmentRequest,
} from '../services/enrollment-catalog';
import { ResubmitApplicantForm } from './ResubmitApplicantForm';
import { RequestDocumentsPanel } from './RequestDocumentsPanel';

const applicantLabels: Record<string, string> = {
  givenNames: 'Nombres', paternalSurname: 'Apellido paterno', maternalSurname: 'Apellido materno',
  documentType: 'Tipo de documento', documentNumber: 'Número de documento', birthDate: 'Fecha de nacimiento',
  sex: 'Sexo', birthPlace: 'Lugar de nacimiento', department: 'Departamento', province: 'Provincia',
  district: 'Distrito', address: 'Dirección actual',
};

function resubmitErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return 'No se pudo reenviar la solicitud. Comprueba la conexión e inténtalo nuevamente.';
  if (error.status === 401) return 'La sesión venció o no es válida. Inicia sesión nuevamente.';
  if (error.status === 403) return 'No tienes autorización para subsanar esta solicitud.';
  if (error.status === 409) return error.message || 'La solicitud ya no se encuentra en un estado que permita subsanarla. Actualiza el detalle.';
  if (error.status === 400) return error.message || 'El backend rechazó los datos corregidos. Revisa el formulario.';
  return error.message || 'No se pudo reenviar la solicitud.';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function formatHistoryValue(value: unknown, present: unknown): string {
  if (present === false) return '(sin dato previo)';
  if (value === null || value === undefined) return '(vacío)';
  if (typeof value === 'string') return value;
  try { return JSON.stringify(value); } catch { return '(dato registrado)'; }
}

function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    PENDIENTE: 'Pendiente', EN_REVISION: 'En revisión', OBSERVADA: 'Observada',
    APROBADA: 'Aprobada', RECHAZADA: 'Rechazada',
  };
  return labels[status] ?? status;
}

export function OwnEnrollmentRequestDetail({ requestId, justCreated, onBack }: {
  requestId: string;
  justCreated?: boolean;
  onBack: () => void;
}) {
  const [request, setRequest] = useState<OwnEnrollmentRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshWarning, setRefreshWarning] = useState<string | null>(null);
  const [resubmitError, setResubmitError] = useState<string | null>(null);
  const [resubmitting, setResubmitting] = useState(false);
  const [editingApplicant, setEditingApplicant] = useState(false);
  const [resubmissionReceipt, setResubmissionReceipt] = useState<{ createdAt: string; comment: string | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchOwnEnrollmentRequest(requestId)
      .then((result) => { if (!cancelled) setRequest(result); })
      .catch((caught: unknown) => {
        if (cancelled) return;
        if (caught instanceof ApiError && caught.status === 401) setError('La sesión venció. Inicia sesión nuevamente.');
        else if (caught instanceof ApiError && caught.status === 403) setError('Tu cuenta no puede consultar esta solicitud.');
        else if (caught instanceof ApiError && caught.status === 404) setError('No se encontró una solicitud propia con ese identificador.');
        else setError('No se pudo cargar el detalle de la solicitud.');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [requestId]);

  const submittedData = request?.applicant?.submittedData;
  const applicant = isRecord(submittedData) ? submittedData : null;
  const changeHistory = applicant && Array.isArray(applicant.changeHistory)
    ? applicant.changeHistory.filter(isRecord)
    : [];
  const isObserved = request?.status === 'OBSERVADA';
  const canCorrectNewStudent = isObserved && request?.requestKind === 'NEW_STUDENT' && applicant !== null;
  const canResubmitRatification = isObserved && request?.requestKind === 'RATIFICATION';

  async function submitCorrection(correctedApplicant: NewStudentApplicant) {
    setResubmitting(true);
    setResubmitError(null);
    try {
      const result = await resubmitOwnEnrollmentRequest(requestId, correctedApplicant);
      setRequest((current) => current ? { ...current, status: result.currentStatus } : current);
      setResubmissionReceipt({ createdAt: result.review.createdAt, comment: result.review.comment });
      setEditingApplicant(false);
      try {
        const refreshed = await fetchOwnEnrollmentRequest(requestId);
        setRequest(refreshed);
        setRefreshWarning(null);
      } catch {
        setRefreshWarning('La solicitud se reenviÃ³, pero no se pudo volver a consultar el detalle. El estado recibido del backend se muestra arriba.');
      }
    } catch (caught: unknown) {
      setResubmitError(resubmitErrorMessage(caught));
    } finally {
      setResubmitting(false);
    }
  }

  async function resubmitRatification() {
    setResubmitting(true);
    setResubmitError(null);
    try {
      const result = await resubmitOwnEnrollmentRequest(requestId);
      setRequest((current) => current ? { ...current, status: result.currentStatus } : current);
      setResubmissionReceipt({ createdAt: result.review.createdAt, comment: result.review.comment });
      try {
        const refreshed = await fetchOwnEnrollmentRequest(requestId);
        setRequest(refreshed);
        setRefreshWarning(null);
      } catch {
        setRefreshWarning('La solicitud se reenviÃ³, pero no se pudo volver a consultar el detalle. El estado recibido del backend se muestra arriba.');
      }
    } catch (caught: unknown) {
      setResubmitError(resubmitErrorMessage(caught));
    } finally {
      setResubmitting(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <button type="button" onClick={onBack} className="mb-5 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">Volver</button>
      {justCreated && <p className="mb-4 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">La solicitud se registró correctamente.</p>}
      {loading ? <p className="text-sm text-slate-500">Cargando solicitud…</p> : error ? <p role="alert" className="text-sm text-rose-700">{error}</p> : request && (
        <>
          <h2 className="text-xl font-bold text-slate-900">Detalle de solicitud</h2>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-slate-500">ID</dt><dd className="mt-1 break-all font-mono text-slate-800">{request.id}</dd></div>
            <div><dt className="text-slate-500">Estado</dt><dd className="mt-1 font-semibold text-slate-800">{statusLabel(request.status)}</dd></div>
            <div><dt className="text-slate-500">Modalidad</dt><dd className="mt-1 text-slate-800">{request.requestKind ?? 'Sin clasificar'}</dd></div>
          </dl>
          {applicant && <section className="mt-6">
            <h3 className="font-semibold text-slate-800">Datos declarados del postulante</h3>
            <dl className="mt-3 grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
              {Object.entries(applicantLabels).filter(([key]) => applicant[key] !== undefined).map(([key, label]) => (
                <div key={key}><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-1 text-slate-800">{String(applicant[key])}</dd></div>
              ))}
            </dl>
          </section>}
          <RequestDocumentsPanel
            requestId={request.id}
            requestStatus={request.status}
            requirements={request.requirementSet?.items ?? []}
          />
          {changeHistory.length > 0 && <section className="mt-6">
            <h3 className="font-semibold text-slate-800">Historial de correcciones</h3>
            <ul className="mt-3 space-y-2">{changeHistory.map((entry, index) => (
              <li key={`${String(entry.changedAt)}-${index}`} className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-sm">
                <p className="font-medium text-slate-800">{String(entry.field ?? 'Campo actualizado')}</p>
                <p className="mt-1 text-slate-600">{formatHistoryValue(entry.previousValue, entry.previousValuePresent)} → {formatHistoryValue(entry.newValue, entry.newValuePresent)}</p>
                {typeof entry.changedAt === 'string' && <time className="mt-1 block text-xs text-slate-500">{new Date(entry.changedAt).toLocaleString()}</time>}
              </li>
            ))}</ul>
          </section>}
          <section className="mt-6">
            <h3 className="font-semibold text-slate-800">Observaciones administrativas</h3>
            <p className="mt-1 text-xs text-slate-500">Los comentarios se muestran como fueron registrados y no están vinculados automáticamente a campos del formulario.</p>
            {request.reviews.length ? <ul className="mt-3 space-y-2">{request.reviews.map((review, index) => {
              const isResubmission = review.action === 'SUBSANADA';
              const label = isResubmission ? 'Solicitud subsanada' : `Observación ${index + 1}`;
              return <li key={`${review.createdAt}-${index}`} className={`rounded-xl border p-4 text-sm ${isResubmission ? 'border-blue-200 bg-blue-50 text-blue-950' : 'border-amber-200 bg-amber-50 text-amber-950'}`}>
                <p className="font-semibold">{label}</p>
                <p className="mt-1">{review.comment ?? (isResubmission ? 'La solicitud fue presentada nuevamente.' : 'Observación registrada.')}</p>
                <time className={`mt-2 block text-xs ${isResubmission ? 'text-blue-800' : 'text-amber-800'}`}>{new Date(review.createdAt).toLocaleString()}</time>
              </li>;
            })}</ul> : <p className="mt-2 text-sm text-slate-500">No hay observaciones registradas.</p>}
          </section>
          {resubmissionReceipt && <section className="mt-5 rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-950" aria-live="polite">
            <p className="font-semibold">Solicitud reenviada: SUBSANADA</p>
            {resubmissionReceipt.comment && <p className="mt-1">{resubmissionReceipt.comment}</p>}
            <time className="mt-2 block text-xs">{new Date(resubmissionReceipt.createdAt).toLocaleString()}</time>
          </section>}
          {refreshWarning && <p role="status" className="mt-4 text-sm text-amber-800">{refreshWarning}</p>}

          {canCorrectNewStudent && !editingApplicant && <button type="button" onClick={() => { setEditingApplicant(true); setResubmitError(null); }} className="mt-6 rounded-xl bg-blue-900 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-800">Corregir y subsanar</button>}
          {canCorrectNewStudent && editingApplicant && applicant && <ResubmitApplicantForm
            submittedData={applicant}
            submitting={resubmitting}
            onSubmit={(correction) => void submitCorrection(correction)}
            onCancel={() => setEditingApplicant(false)}
          />}
          {canResubmitRatification && <section className="mt-6 rounded-xl border border-blue-100 bg-blue-50/50 p-4">
            <p className="text-sm text-slate-700">Esta solicitud de ratificación no tiene datos provisionales editables en el contrato actual. Puedes volver a presentarla después de revisar las observaciones.</p>
            {resubmitError && <p role="alert" className="mt-3 text-sm text-rose-700">{resubmitError}</p>}
            <button type="button" onClick={() => void resubmitRatification()} disabled={resubmitting} className="mt-4 rounded-xl bg-blue-900 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{resubmitting ? 'Reenviando…' : 'Reenviar ratificación'}</button>
          </section>}
          {canCorrectNewStudent && resubmitError && <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{resubmitError}</p>}
          {isObserved && request.requestKind === 'NEW_STUDENT' && !applicant && <p role="status" className="mt-5 text-sm text-amber-800">No hay datos provisionales disponibles para editar.</p>}
          {request.status !== 'OBSERVADA' && <p className="mt-6 text-xs text-slate-500">La solicitud solo puede reenviarse cuando el backend la devuelve en estado OBSERVADA.</p>}
        </>
      )}
    </section>
  );
}
