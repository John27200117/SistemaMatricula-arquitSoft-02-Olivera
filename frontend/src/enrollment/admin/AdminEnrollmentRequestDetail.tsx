import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '../../services/api';
import { AdminDocumentTools } from './AdminDocumentTools';
import {
  approveAdminEnrollmentRequest,
  fetchAdminEnrollmentRequest,
  observeAdminEnrollmentRequest,
  rejectAdminEnrollmentRequest,
  startAdminEnrollmentRequestReview,
  type AdminEnrollmentRequestDetail as AdminRequest,
} from '../../services/enrollment-catalog';

type DeclaredIdentity = { documentType: string; documentNumber: string };
type ConfirmationAction = 'approve' | 'reject' | null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function declaredIdentityDocuments(request: AdminRequest): DeclaredIdentity[] {
  const data = request.applicant?.submittedData;
  if (!isRecord(data)) return [];
  const values: DeclaredIdentity[] = [];
  const rootType = data.documentType;
  const rootNumber = data.documentNumber;
  if (typeof rootType === 'string' && rootType.trim() && typeof rootNumber === 'string' && rootNumber.trim()) {
    values.push({ documentType: rootType, documentNumber: rootNumber });
  }
  if (Array.isArray(data.identityDocuments)) {
    for (const item of data.identityDocuments) {
      if (!isRecord(item)) continue;
      if (typeof item.documentType === 'string' && item.documentType.trim() && typeof item.documentNumber === 'string' && item.documentNumber.trim()) {
        values.push({ documentType: item.documentType, documentNumber: item.documentNumber });
      }
    }
  }
  const unique = new Map<string, DeclaredIdentity>();
  for (const item of values) {
    const key = JSON.stringify([item.documentType.trim().toUpperCase(), item.documentNumber.trim().toUpperCase()]);
    if (!unique.has(key)) unique.set(key, item);
  }
  return [...unique.values()];
}

function identityKey(item: DeclaredIdentity): string {
  return JSON.stringify([item.documentType.trim().toUpperCase(), item.documentNumber.trim().toUpperCase()]);
}

function declaredApplicantName(request: AdminRequest): string {
  const data = request.applicant?.submittedData;
  if (!isRecord(data)) return 'Nombre no disponible';
  return ['givenNames', 'paternalSurname', 'maternalSurname']
    .map((key) => data[key])
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .map((value) => value.trim())
    .join(' ') || 'Nombre no disponible';
}

const fieldLabels: Record<string, string> = {
  givenNames: 'Nombres', paternalSurname: 'Apellido paterno', maternalSurname: 'Apellido materno',
  documentType: 'Tipo de documento', documentNumber: 'Número de documento', birthDate: 'Fecha de nacimiento',
  sex: 'Sexo', birthPlace: 'Lugar de nacimiento', department: 'Departamento', province: 'Provincia',
  district: 'Distrito', address: 'Dirección', identityDocuments: 'Documentos de identidad declarados',
  disability: 'Declaración de discapacidad', declared: 'Declaración realizada',
  supportingDocumentTypes: 'Tipos de documento acreditativo declarados', changeHistory: 'Historial de cambios declarados',
  field: 'Campo', previousValue: 'Valor anterior', newValue: 'Valor nuevo', changedBy: 'Usuario que realizó el cambio', changedAt: 'Fecha del cambio',
};

const statusStyles: Record<string, string> = {
  PENDIENTE: 'bg-slate-100 text-slate-700', EN_REVISION: 'bg-blue-100 text-blue-800',
  OBSERVADA: 'bg-amber-100 text-amber-900', APROBADA: 'bg-emerald-100 text-emerald-800',
  RECHAZADA: 'bg-rose-100 text-rose-800',
};
const statusLabels: Record<string, string> = {
  PENDIENTE: 'Pendiente', EN_REVISION: 'En revisión', OBSERVADA: 'Observada',
  APROBADA: 'Aprobada', RECHAZADA: 'Rechazada',
};
const reviewLabels: Record<string, string> = {
  PRESENTADA: 'Solicitud presentada', REVISION_INICIADA: 'Revisión iniciada', OBSERVADA: 'Solicitud observada',
  SUBSANADA: 'Solicitud subsanada', APROBADA: 'Solicitud aprobada', RECHAZADA: 'Solicitud rechazada',
};
const reviewTransitions: Record<string, string> = {
  PRESENTADA: 'Pendiente', REVISION_INICIADA: 'Pendiente → En revisión', OBSERVADA: 'En revisión → Observada',
  SUBSANADA: 'Observada → Pendiente', APROBADA: 'En revisión → Aprobada', RECHAZADA: 'En revisión → Rechazada',
};

function displayKind(kind: string | null): string {
  if (kind === 'NEW_STUDENT') return 'Matrícula nueva';
  if (kind === 'RATIFICATION') return 'Ratificación';
  if (kind === 'TRANSFER') return 'Traslado';
  return kind ?? 'Sin clasificación';
}

function displayDate(value: string | Date): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Fecha no disponible' : date.toLocaleString('es-PE');
}

function requestError(error: unknown): string {
  if (error instanceof ApiError && error.status === 401) return 'La sesión venció o no se pudo validar. Inicia sesión nuevamente.';
  if (error instanceof ApiError && error.status === 403) return 'Tu cuenta no tiene permiso para consultar este expediente.';
  if (error instanceof ApiError && error.status === 404) return 'La solicitud no existe o ya no está disponible.';
  if (error instanceof ApiError) return `No se pudo cargar el expediente (HTTP ${error.status}).`;
  return 'No se pudo conectar con el backend. Comprueba la conexión e inténtalo nuevamente.';
}

function operationError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'La sesión venció o no se pudo validar. Inicia sesión nuevamente.';
    if (error.status === 403) return 'Tu cuenta no tiene permiso para realizar esta operación.';
    if (error.status === 404) return 'La solicitud ya no existe o no está disponible.';
    if (error.status === 409) return `${error.message || 'La solicitud no se puede procesar en su estado actual.'} Actualiza el expediente antes de continuar.`;
    if (error.status === 400 || error.status === 422) return error.message || 'El comentario no cumple la validación del servidor.';
    if (error.status >= 500) return 'El servidor encontró un error inesperado. No se reintentó la operación.';
    return error.message || `No se pudo completar la operación (HTTP ${error.status}).`;
  }
  return 'No se pudo completar la operación. Comprueba la conexión; no se reintentó automáticamente.';
}

export function AdminEnrollmentRequestDetail({ requestId, onBack }: { requestId: string; onBack: () => void }) {
  const [request, setRequest] = useState<AdminRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionConflict, setActionConflict] = useState(false);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [refreshWarning, setRefreshWarning] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [commentValidation, setCommentValidation] = useState<string | null>(null);
  const [confirmObservation, setConfirmObservation] = useState(false);
  const [confirmDecision, setConfirmDecision] = useState<ConfirmationAction>(null);
  const [selectedIdentityKey, setSelectedIdentityKey] = useState('');
  const [approvalValidation, setApprovalValidation] = useState<string | null>(null);
  const [rejectionComment, setRejectionComment] = useState('');
  const [rejectionValidation, setRejectionValidation] = useState<string | null>(null);
  const actionLock = useRef(false);
  const identityDocuments = request ? declaredIdentityDocuments(request) : [];
  const selectedIdentity = identityDocuments.find((item) => identityKey(item) === selectedIdentityKey) ?? null;
  const requirementItems = request?.requirementSet?.items ?? [];
  const requestDocuments = request?.documents ?? [];
  const approvalSupported = request?.requestKind === 'NEW_STUDENT' || request?.requestKind === 'TRANSFER'
    || ((request?.requestKind === 'RATIFICATION' || request?.requestKind === null) && request.studentId !== null);

  useEffect(() => {
    let active = true;
    void fetchAdminEnrollmentRequest(requestId)
      .then((result) => { if (active) { setRequest(result); setError(null); } })
      .catch((caught: unknown) => { if (active) { setRequest(null); setError(requestError(caught)); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [requestId, reloadCount]);

  function retry() {
    setLoading(true);
    setError(null);
    setActionError(null);
    setActionConflict(false);
    setRefreshWarning(null);
    setReloadCount((count) => count + 1);
  }

  async function refreshAfterAction() {
    try {
      const refreshed = await fetchAdminEnrollmentRequest(requestId);
      setRequest(refreshed);
      setRefreshWarning(null);
    } catch {
      setRefreshWarning('La operación fue registrada, pero no se pudo actualizar el expediente. Usa “Actualizar expediente” para volver a consultar.');
    }
  }

  async function runStartReview() {
    if (actionLock.current) return;
    actionLock.current = true;
    setActionLoading(true);
    setActionError(null);
    setActionConflict(false);
    setActionSuccess(null);
    setRefreshWarning(null);
    try {
      const result = await startAdminEnrollmentRequestReview(requestId);
      setActionSuccess(`Revisión iniciada: ${result.previousStatus} → ${result.currentStatus}.`);
      await refreshAfterAction();
    } catch (caught: unknown) {
      setActionError(operationError(caught));
      setActionConflict(caught instanceof ApiError && caught.status === 409);
    } finally {
      actionLock.current = false;
      setActionLoading(false);
    }
  }

  function requestObservationConfirmation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedComment = comment.trim();
    if (normalizedComment.length < 5 || normalizedComment.length > 1000) {
      setCommentValidation('El comentario debe tener entre 5 y 1000 caracteres, sin contar espacios exteriores.');
      return;
    }
    setCommentValidation(null);
    setConfirmObservation(true);
  }

  async function confirmAndObserve() {
    if (actionLock.current) return;
    actionLock.current = true;
    const normalizedComment = comment.trim();
    setActionLoading(true);
    setActionError(null);
    setActionConflict(false);
    setActionSuccess(null);
    setRefreshWarning(null);
    try {
      const result = await observeAdminEnrollmentRequest(requestId, normalizedComment);
      setActionSuccess(`Observación registrada: ${result.previousStatus} → ${result.currentStatus}.`);
      setConfirmObservation(false);
      setComment('');
      await refreshAfterAction();
    } catch (caught: unknown) {
      setActionError(operationError(caught));
      setActionConflict(caught instanceof ApiError && caught.status === 409);
      setConfirmObservation(false);
    } finally {
      actionLock.current = false;
      setActionLoading(false);
    }
  }

  function requestApprovalConfirmation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if ((request?.requestKind === 'NEW_STUDENT' || request?.requestKind === 'TRANSFER') && !selectedIdentity) {
      setApprovalValidation('Selecciona uno de los documentos de identidad declarados para continuar.');
      return;
    }
    setApprovalValidation(null);
    setConfirmDecision('approve');
  }

  function requestRejectionConfirmation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedComment = rejectionComment.trim();
    if (normalizedComment.length < 5 || normalizedComment.length > 1000) {
      setRejectionValidation('El motivo debe tener entre 5 y 1000 caracteres, sin contar espacios exteriores.');
      return;
    }
    setRejectionValidation(null);
    setConfirmDecision('reject');
  }

  async function confirmDecisionAction() {
    if (!request || !confirmDecision || actionLock.current) return;
    actionLock.current = true;
    setActionLoading(true);
    setActionError(null);
    setActionConflict(false);
    setActionSuccess(null);
    setRefreshWarning(null);
    try {
      if (confirmDecision === 'approve') {
        const approval = (request.requestKind === 'NEW_STUDENT' || request.requestKind === 'TRANSFER') && selectedIdentity
          ? { documentType: selectedIdentity.documentType, documentNumber: selectedIdentity.documentNumber }
          : {};
        const result = await approveAdminEnrollmentRequest(requestId, approval);
        const details = [
          `Estado: ${result.currentStatus}.`,
          `Matrícula: ${result.enrollment.id}.`,
          result.student ? `Estudiante: ${result.student.id}.` : null,
          result.vacancy ? `Ocupación: ${result.vacancy.currentOccupiedCount}/${result.vacancy.capacity}.` : null,
        ].filter((part): part is string => Boolean(part));
        setActionSuccess(`Aprobación registrada por el servidor. ${details.join(' ')}`);
      } else {
        const result = await rejectAdminEnrollmentRequest(requestId, rejectionComment.trim());
        setActionSuccess(`Rechazo registrado por el servidor. Estado: ${result.currentStatus}. Acción: ${result.review.action}.`);
        setRejectionComment('');
      }
      setConfirmDecision(null);
      await refreshAfterAction();
    } catch (caught: unknown) {
      setActionError(operationError(caught));
      setActionConflict(caught instanceof ApiError && caught.status === 409);
      setConfirmDecision(null);
    } finally {
      actionLock.current = false;
      setActionLoading(false);
    }
  }

  return (
    <main className="space-y-5">
      <button type="button" onClick={onBack} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Volver a solicitudes</button>
      {loading && <section role="status" className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">Cargando expediente administrativo…</section>}
      {!loading && error && <section className="rounded-2xl border border-rose-100 bg-white p-6 shadow-sm">
        <h2 className="font-bold text-slate-900">No se pudo abrir el expediente</h2>
        <p role="alert" className="mt-2 text-sm text-rose-800">{error}</p>
        <button type="button" onClick={retry} className="mt-4 rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white">Reintentar</button>
      </section>}
      {!loading && request && <>
        {actionSuccess && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">{actionSuccess}</p>}
        {actionError && <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"><p role="alert">{actionError}</p>{actionConflict && <button type="button" onClick={retry} disabled={loading || actionLoading} className="mt-2 font-semibold underline disabled:opacity-50">Actualizar expediente</button>}</div>}
        {refreshWarning && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"><p>{refreshWarning}</p><button type="button" onClick={retry} disabled={loading || actionLoading} className="mt-2 font-semibold underline disabled:opacity-50">Actualizar expediente</button></div>}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-wide text-blue-800">Expediente administrativo</p>
            <h1 className="mt-2 text-2xl font-bold text-slate-900">Resumen de solicitud</h1>
            <p className="mt-2 break-all font-mono text-xs text-slate-600">{request.id}</p>
          </div><StatusBadge status={request.status} /></div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Info label="Modalidad" value={displayKind(request.requestKind)} />
            <Info label="Estado" value={statusLabels[request.status] ?? request.status} />
            <Info label="ID interno del remitente" value={request.submittedByUserId} />
            <Info label="Fecha de creación" value={displayDate(request.createdAt)} />
            <Info label="Fecha de actualización" value={displayDate(request.updatedAt)} />
            <Info label="ID del estudiante" value={request.studentId} />
            {request.requestKind === 'TRANSFER' && <Info label="Institución de procedencia" value={request.transferOriginInstitution} />}
          </div>
        </section>

        <Section title="Información del postulante o estudiante">
          {request.applicant && <>
            <p className="mb-4 text-xs font-semibold uppercase tracking-wide text-blue-800">Datos provisionales declarados</p>
            <JsonValue value={request.applicant.submittedData} />
            <p className="mt-4 text-xs text-slate-500">Datos provisionales recibidos: {displayDate(request.applicant.createdAt)} · Última actualización: {displayDate(request.applicant.updatedAt)}</p>
          </>}
          {request.student && <>
            <p className="mb-4 text-xs font-semibold uppercase tracking-wide text-blue-800">Registro de estudiante</p>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Info label="ID del estudiante" value={request.student.id} />
              <Info label="Nombres" value={request.student.givenNames} />
              <Info label="Apellido paterno" value={request.student.paternalSurname} />
              <Info label="Apellido materno" value={request.student.maternalSurname} />
              <Info label="Tipo de documento" value={request.student.documentType} />
              <Info label="Número de documento" value={request.student.documentNumber} />
              <Info label="Fecha de nacimiento" value={request.student.birthDate ? displayDate(request.student.birthDate) : null} />
              <Info label="Sexo" value={request.student.sex} />
              <Info label="Lugar de nacimiento" value={request.student.birthPlace} />
              <Info label="Departamento" value={request.student.department} />
              <Info label="Provincia" value={request.student.province} />
              <Info label="Distrito" value={request.student.district} />
              <Info label="Dirección" value={request.student.address} />
            </div>
          </>}
          {!request.applicant && !request.student && <p className="text-sm text-slate-600">La respuesta no incluye datos del postulante ni de un estudiante.</p>}
        </Section>

        <Section title="Información académica">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Info label="Periodo académico" value={String(request.academicPeriod.academicYear)} />
            <Info label="ID del periodo" value={request.academicPeriod.id} />
            <Info label="ID de la vacante" value={request.vacancy.id} />
            <Info label="Grado" value={request.vacancy.grade.displayName} />
            <Info label="ID del grado" value={request.vacancy.grade.id} />
            <Info label="Sección" value={request.vacancy.section.displayName} />
            <Info label="ID de la sección" value={request.vacancy.section.id} />
            <Info label="Capacidad de vacante" value={String(request.vacancy.capacity)} />
            <Info label="Ocupación registrada" value={String(request.vacancy.occupiedCount)} />
            <Info label="Conjunto de requisitos" value={request.requirementSet?.enrollmentTypeLabelSnapshot ?? 'No disponible'} />
            <Info label="ID del conjunto" value={request.requirementSet?.id ?? 'No disponible'} />
            <Info label="Versión" value={request.requirementSet ? String(request.requirementSet.versionNo) : null} />
            <Info label="Estado del conjunto" value={request.requirementSet?.status ?? 'No disponible'} />
          </div>
          {request.enrollment && <div className="mt-5 rounded-xl border border-emerald-100 bg-emerald-50 p-4">
            <h3 className="font-semibold text-emerald-950">Matrícula registrada</h3>
            <p className="mt-2 break-all font-mono text-xs text-emerald-900">ID: {request.enrollment.id}</p>
            <p className="mt-1 text-sm text-emerald-900">Aprobada: {displayDate(request.enrollment.approvedAt)}</p>
          </div>}
        </Section>

        <Section title="Documentos y requisitos">
          {!request.requirementSet ? <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">No hay un conjunto de requisitos disponible en la respuesta para esta solicitud.</p> : requirementItems.length === 0 ? <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">La versión publicada no contiene ítems de requisitos.</p> : <>
            <h3 className="mb-2 font-semibold text-slate-800">Requisitos de matrícula</h3>
            <p className="mb-3 text-sm text-slate-600">Versión {request.requirementSet.versionNo} · {request.requirementSet.enrollmentTypeLabelSnapshot}</p>
            <ul className="space-y-3">{requirementItems.map((item) => <li key={item.id} className="rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><h3 className="font-semibold text-slate-800">{item.name}</h3><p className="mt-1 text-sm text-slate-600">{item.description ?? 'Sin descripción registrada.'}</p></div>
                <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${item.isRequired ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700'}`}>{item.isRequired ? 'Obligatorio' : 'Opcional'}</span>
              </div>
              <p className="mt-3 text-sm font-medium text-slate-700">{item.hasDocumentRecord ? 'Registro documental asociado' : 'Sin registro documental asociado'}</p>
            </li>)}</ul>
            <p className="mt-3 rounded-lg bg-blue-50 p-3 text-xs leading-relaxed text-blue-950">El registro asociado confirma que hay metadatos vinculados al requisito. Esta vista no comprueba que el archivo esté físicamente disponible ni que haya sido revisado o verificado.</p>
          </>}
          {requestDocuments.length === 0 ? <p className="mt-4 text-sm text-slate-600">No hay registros documentales asociados a esta solicitud. La respuesta no permite identificar requisitos pendientes específicos.</p> : <ul className="mt-4 space-y-3">
            {requestDocuments.map((document) => <li key={document.id} className="rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-semibold text-slate-800">Registro documental existente</p><p className="mt-1 text-xs text-slate-500">{document.category ?? 'Categoría no informada'}</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700">{document.availabilityStatus === 'AVAILABLE' ? 'Archivo disponible' : document.availabilityStatus === 'MISSING' ? 'Archivo no disponible' : 'Disponibilidad desconocida'}</span></div>
              <div className="mt-3 grid gap-2 text-xs text-slate-600 sm:grid-cols-2">
                <Info label="ID del registro" value={document.id} />
                <Info label="ID del conjunto" value={document.requirementSetId} />
                <Info label="ID del ítem relacionado" value={document.requirementSetItemId} />
                <Info label="Versión" value={String(document.version)} />
                <Info label="Fecha de registro" value={displayDate(document.uploadedAt)} />
              </div>
              <p className="mt-3 text-xs text-slate-500">Disponibilidad según la última comprobación: {document.availabilityStatus}. La revisión manual se muestra por separado.</p>
            </li>)}
          </ul>}
        </Section>

        <AdminDocumentTools
          requestId={request.id}
          requestStatus={request.status}
          documents={request.documents}
          requirements={request.requirementSet?.items ?? []}
          historicalClassificationPending={request.enrollment?.disabilityPriorityEligible === null}
          onUpdated={refreshAfterAction}
        />

        {request.status === 'PENDIENTE' && <Section title="Acciones de revisión">
          <p className="mb-4 text-sm text-slate-600">Iniciar la revisión cambiará el estado de PENDIENTE a EN_REVISION y registrará la acción en el historial.</p>
          <button type="button" onClick={() => void runStartReview()} disabled={actionLoading || refreshWarning !== null} className="rounded-lg bg-blue-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
            {actionLoading ? 'Procesando…' : 'Iniciar revisión'}
          </button>
        </Section>}

        {request.status === 'EN_REVISION' && <Section title="Registrar observación">
          <p className="mb-4 text-sm text-slate-600">La observación se registrará como comentario general; no se vincula a campos específicos.</p>
          <form onSubmit={requestObservationConfirmation} className="space-y-3">
            <label htmlFor="admin-observation-comment" className="block text-sm font-semibold text-slate-700">Comentario (5 a 1000 caracteres)</label>
            <textarea id="admin-observation-comment" value={comment} onChange={(event) => { setComment(event.target.value); setCommentValidation(null); }} minLength={5} maxLength={1000} required rows={5} disabled={actionLoading || refreshWarning !== null} aria-describedby={commentValidation ? 'admin-observation-error' : undefined} className="block w-full resize-y rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50" />
            <div className="flex items-center justify-between text-xs text-slate-500"><span>{comment.length}/1000</span><span>El backend verifica nuevamente el estado.</span></div>
            {commentValidation && <p id="admin-observation-error" role="alert" className="text-sm text-rose-700">{commentValidation}</p>}
            <button type="submit" disabled={actionLoading || refreshWarning !== null} className="rounded-lg bg-amber-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-50">Revisar observación</button>
          </form>
          {confirmObservation && <div role="dialog" aria-modal="true" aria-labelledby="confirm-observation-title" className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4">
            <section className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
              <h3 id="confirm-observation-title" className="text-lg font-bold text-slate-900">Confirmar observación</h3>
              <p className="mt-2 text-sm text-slate-600">Se registrará este comentario y la solicitud pasará a OBSERVADA.</p>
              <blockquote className="mt-4 whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-4 text-sm text-slate-800">{comment.trim()}</blockquote>
              <div className="mt-5 flex flex-wrap justify-end gap-3">
                <button type="button" onClick={() => setConfirmObservation(false)} disabled={actionLoading} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">Cancelar</button>
                <button type="button" onClick={() => void confirmAndObserve()} disabled={actionLoading} className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{actionLoading ? 'Registrando…' : 'Confirmar y registrar'}</button>
              </div>
            </section>
          </div>}
        </Section>}

        {request.status === 'EN_REVISION' && <Section title="Decisión administrativa">
          {approvalSupported ? <form onSubmit={requestApprovalConfirmation} className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-4 sm:p-5">
            <h3 className="font-semibold text-emerald-950">Aprobar solicitud</h3>
            <p className="mt-2 text-sm text-slate-700">Resumen previo: {request.requestKind === 'NEW_STUDENT' || request.requestKind === 'TRANSFER'
              ? `postulante ${declaredApplicantName(request)}; al aprobar se creará el registro del estudiante y su matrícula.`
              : `se reutilizará el estudiante vinculado (${request.studentId}) y se registrará la matrícula.`}</p>
            {(request.requestKind === 'NEW_STUDENT' || request.requestKind === 'TRANSFER') && <div className="mt-4">
              <label htmlFor="approval-identity-document" className="block text-sm font-semibold text-slate-700">Documento definitivo declarado</label>
              {identityDocuments.length > 0 ? <select id="approval-identity-document" required value={selectedIdentityKey} onChange={(event) => { setSelectedIdentityKey(event.target.value); setApprovalValidation(null); }} disabled={actionLoading || refreshWarning !== null} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm disabled:bg-slate-50">
                <option value="">Selecciona un documento declarado</option>
                {identityDocuments.map((identity) => <option key={identityKey(identity)} value={identityKey(identity)}>{identity.documentType} · {identity.documentNumber}</option>)}
              </select> : <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">No hay un documento de identidad completo en los datos declarados para seleccionar. La aprobación no puede enviarse desde este formulario.</p>}
              {selectedIdentity && <p className="mt-2 text-xs text-slate-600">Se enviará al backend el tipo y número seleccionados, que se contrastarán con los documentos declarados.</p>}
            </div>}
            <p className="mt-3 text-xs leading-relaxed text-slate-600">El backend vuelve a validar requisitos, identidad y disponibilidad de vacantes. Si alguna comprobación falla, se mostrará el error y la solicitud no se forzará.</p>
            {approvalValidation && <p role="alert" className="mt-3 text-sm text-rose-700">{approvalValidation}</p>}
            <button type="submit" disabled={actionLoading || refreshWarning !== null || ((request.requestKind === 'NEW_STUDENT' || request.requestKind === 'TRANSFER') && identityDocuments.length === 0)} className="mt-4 rounded-lg bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50">Preparar aprobación</button>
          </form> : <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">No se ofrece aprobación: la modalidad o la relación con un estudiante no coincide con los caminos de aprobación existentes.</p>}

          <form onSubmit={requestRejectionConfirmation} className="mt-5 rounded-xl border border-rose-100 bg-rose-50/50 p-4 sm:p-5">
            <h3 className="font-semibold text-rose-950">Rechazar solicitud</h3>
            <p className="mt-2 text-sm text-slate-700">El endpoint requiere un motivo de entre 5 y 1000 caracteres.</p>
            <label htmlFor="rejection-comment" className="mt-4 block text-sm font-semibold text-slate-700">Motivo del rechazo</label>
            <textarea id="rejection-comment" value={rejectionComment} onChange={(event) => { setRejectionComment(event.target.value); setRejectionValidation(null); }} minLength={5} maxLength={1000} required rows={4} disabled={actionLoading || refreshWarning !== null} aria-describedby={rejectionValidation ? 'rejection-validation-error' : undefined} className="mt-1 block w-full resize-y rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-rose-700 focus:ring-2 focus:ring-rose-100 disabled:bg-slate-50" />
            <div className="mt-1 flex items-center justify-between text-xs text-slate-500"><span>{rejectionComment.length}/1000</span><span>El motivo se guardará en el historial.</span></div>
            {rejectionValidation && <p id="rejection-validation-error" role="alert" className="mt-2 text-sm text-rose-700">{rejectionValidation}</p>}
            <button type="submit" disabled={actionLoading || refreshWarning !== null} className="mt-4 rounded-lg bg-rose-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-900 disabled:cursor-not-allowed disabled:opacity-50">Preparar rechazo</button>
          </form>

          {confirmDecision && <div role="dialog" aria-modal="true" aria-labelledby="confirm-decision-title" className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4">
            <section className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
              <h3 id="confirm-decision-title" className="text-lg font-bold text-slate-900">{confirmDecision === 'approve' ? 'Confirmar aprobación' : 'Confirmar rechazo'}</h3>
              {confirmDecision === 'approve' ? <>
                <p className="mt-2 text-sm text-slate-600">Vas a aprobar a {request.requestKind === 'NEW_STUDENT' || request.requestKind === 'TRANSFER' ? declaredApplicantName(request) : `el estudiante ${request.studentId}`}.</p>
                {selectedIdentity && <p className="mt-2 text-sm text-slate-700">Documento definitivo: {selectedIdentity.documentType} · {selectedIdentity.documentNumber}</p>}
                <p className="mt-2 text-xs text-slate-500">El servidor comprobará requisitos, duplicidad de identidad y cupos antes de confirmar.</p>
              </> : <>
                <p className="mt-2 text-sm text-slate-600">Se registrará el motivo y la solicitud pasará a RECHAZADA.</p>
                <blockquote className="mt-4 whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-4 text-sm text-slate-800">{rejectionComment.trim()}</blockquote>
              </>}
              <div className="mt-5 flex flex-wrap justify-end gap-3">
                <button type="button" onClick={() => setConfirmDecision(null)} disabled={actionLoading} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">Cancelar</button>
                <button type="button" onClick={() => void confirmDecisionAction()} disabled={actionLoading} className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 ${confirmDecision === 'approve' ? 'bg-emerald-800' : 'bg-rose-800'}`}>
                  {actionLoading ? 'Procesando…' : confirmDecision === 'approve' ? 'Confirmar y aprobar' : 'Confirmar y rechazar'}
                </button>
              </div>
            </section>
          </div>}
        </Section>}

        <Section title="Historial administrativo">
          {request.reviews.length === 0 ? <p className="text-sm text-slate-600">No hay revisiones registradas.</p> : <ol className="space-y-4">
            {[...request.reviews].sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()).map((review) => <li key={review.id} className="relative border-l-2 border-blue-100 pb-2 pl-5 last:pb-0">
              <span className="absolute -left-[7px] top-1 h-3 w-3 rounded-full bg-blue-700" aria-hidden="true" />
              <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="font-semibold text-slate-900">{reviewLabels[review.action] ?? review.action}</h3><time className="text-xs text-slate-500">{displayDate(review.createdAt)}</time></div>
              <p className="mt-1 text-xs text-slate-600">Estado relacionado: {reviewTransitions[review.action] ?? 'No indicado por la acción devuelta'}</p>
              <p className="mt-1 break-all text-xs text-slate-600">Actor ID: {review.actorUserId}</p>
              {review.comment && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{review.comment}</p>}
            </li>)}
          </ol>}
        </Section>

        <Section title="Historial de revisiones documentales">
          <DocumentReviewHistory documents={requestDocuments} requirementItems={requirementItems} />
        </Section>
      </>}
    </main>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7"><h2 className="mb-5 text-lg font-bold text-slate-900">{title}</h2>{children}</section>;
}

function DocumentReviewHistory({ documents, requirementItems }: {
  documents: AdminRequest['documents'];
  requirementItems: NonNullable<AdminRequest['requirementSet']>['items'];
}) {
  const reviewedDocuments = documents
    .map((document) => ({
      document,
      reviews: [...document.reviews].sort((left, right) =>
        new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime() || right.id.localeCompare(left.id)),
    }))
    .filter(({ reviews }) => reviews.length > 0);
  const historicallyReviewedDocuments = documents
    .map((document) => ({
      document,
      reviews: [...(document.historicalEvidenceReviews ?? [])].sort((left, right) =>
        new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime() || right.id.localeCompare(left.id)),
    }))
    .filter(({ reviews }) => reviews.length > 0);

  if (reviewedDocuments.length === 0 && historicallyReviewedDocuments.length === 0) {
    return <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">Todavía no hay revisiones documentales registradas.</p>;
  }

  return <div className="space-y-6">
    <p className="text-sm text-slate-600">Las decisiones de cada archivo se muestran por separado del historial administrativo de la solicitud.</p>
    {reviewedDocuments.length > 0 && <section className="space-y-4">
      <h3 className="font-semibold text-slate-900">Revisiones documentales actuales</h3>
    {reviewedDocuments.map(({ document, reviews }) => {
      const requirementName = document.requirementSetItemId
        ? requirementItems.find((item) => item.id === document.requirementSetItemId)?.name
        : null;
      const documentName = requirementName ?? (document.requirementSetItemId ? 'Requisito asociado' : document.category ?? 'Documento complementario');
      return <article key={document.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-slate-900">{documentName}</h3>
          <span className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-slate-700">Versión {document.version}{document.isCurrentVersion ? ' · vigente' : ' · histórica'}</span>
        </div>
        <ol className="mt-3 space-y-3">
          {reviews.map((review) => <li key={review.id} className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${review.decision === 'APPROVED' ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}`}>
                {review.decision === 'APPROVED' ? 'Aprobado' : 'Observado'}
              </span>
              <time dateTime={review.createdAt} className="text-xs text-slate-500">{displayDate(review.createdAt)}</time>
            </div>
            <p className="mt-2 break-all text-xs text-slate-600">Identificador del revisor: {review.reviewerUserId}</p>
            {review.verifiedEvidenceType && <p className="mt-2 text-xs text-indigo-800">Alternativa documental comprobada: {review.verifiedEvidenceType.displayName}</p>}
            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{review.comment?.trim() || 'Sin comentario registrado.'}</p>
          </li>)}
        </ol>
      </article>;
    })}
    </section>}
    {historicallyReviewedDocuments.length > 0 && <section className="space-y-4">
      <h3 className="font-semibold text-slate-900">Compatibilidad documental histórica</h3>
      <p className="text-sm text-slate-600">Estas verificaciones se registran separadamente; por sí solas no clasifican la matrícula.</p>
      {historicallyReviewedDocuments.map(({ document, reviews }) => {
        const requirementName = document.requirementSetItemId
          ? requirementItems.find((item) => item.id === document.requirementSetItemId)?.name
          : null;
        return <article key={`historical-${document.id}`} className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-semibold text-slate-900">{requirementName ?? 'Evidencia histórica'} · versión {document.version}</h4>
          </div>
          <ol className="mt-3 space-y-3">
            {reviews.map((review) => <li key={review.id} className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${review.decision === 'APPROVED' ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}`}>
                  {review.decision === 'APPROVED' ? 'Aprobado' : 'Observado'} · {review.evidenceType.displayName}
                </span>
                <time dateTime={review.createdAt} className="text-xs text-slate-500">{displayDate(review.createdAt)}</time>
              </div>
              <p className="mt-2 break-all text-xs text-slate-600">Identificador del revisor: {review.reviewerUserId}</p>
              <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{review.justification}</p>
            </li>)}
          </ol>
        </article>;
      })}
    </section>}
  </div>;
}

function Info({ label, value }: { label: string; value: string | null | undefined }) {
  return <div className="min-w-0"><dt className="text-xs font-medium text-slate-500">{label}</dt><dd className="mt-1 break-words text-sm text-slate-800">{value || 'No informado'}</dd></div>;
}

function StatusBadge({ status }: { status: string }) {
  return <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${statusStyles[status] ?? 'bg-slate-100 text-slate-700'}`}>{statusLabels[status] ?? status}</span>;
}

function JsonValue({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <span className="text-slate-400">No informado</span>;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return <span>{String(value)}</span>;
  if (Array.isArray(value)) return value.length === 0 ? <span className="text-slate-400">Sin elementos</span> : <ul className="space-y-2">{value.map((entry, index) => <li key={index} className="rounded-lg bg-slate-50 p-3"><JsonValue value={entry} /></li>)}</ul>;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return <span className="text-slate-400">Sin datos</span>;
    return <dl className="grid gap-x-5 gap-y-3 sm:grid-cols-2">{entries.map(([key, entry]) => <div key={key} className="min-w-0"><dt className="text-xs font-medium text-slate-500">{fieldLabels[key] ?? key}</dt><dd className="mt-1 break-words text-sm text-slate-800"><JsonValue value={entry} /></dd></div>)}</dl>;
  }
  return <span className="text-slate-400">No disponible</span>;
}
