import { useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../services/api';
import {
  createNewStudentEnrollmentRequest,
  type CreatedEnrollmentRequest,
  type EnrollmentType,
  type Vacancy,
} from '../services/enrollment-catalog';
import {
  applicantTextFields,
  buildNewStudentApplicant,
  emptyApplicantDraft,
  validateNewStudentRequest,
  type ApplicantDraft,
} from './new-student-form-model';

interface NewStudentEnrollmentRequestFormProps {
  enrollmentTypes: EnrollmentType[];
  vacancies: Vacancy[];
  loading: boolean;
  error: string | null;
  onViewRequest: (requestId: string) => void;
}

function errorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return 'No se pudo enviar la solicitud. Comprueba la conexión e inténtalo nuevamente.';
  if (error.status === 401) return 'La sesión venció o no es válida. Inicia sesión nuevamente.';
  if (error.status === 403) return 'Tu cuenta no tiene permiso para registrar esta solicitud.';
  if (error.status === 409) {
    const body = error.body;
    const code = body && typeof body === 'object' && 'code' in body ? body.code : undefined;
    if (code === 'IDEMPOTENCY_KEY_REUSED') return 'La clave ya se utilizó con otros datos. Revisa el formulario e inténtalo de nuevo.';
    if (code === 'IDEMPOTENCY_IN_PROGRESS') return 'La solicitud con esta clave todavía se está procesando. Puedes volver a intentar sin cambiar los datos.';
    return error.message || 'La operación entra en conflicto con el estado actual de la vacante o la solicitud.';
  }
  if (error.status === 400) return error.message || 'Revisa los campos enviados e inténtalo nuevamente.';
  return error.message || 'No se pudo enviar la solicitud. Inténtalo nuevamente.';
}

function newIdempotencyKey(): string {
  return globalThis.crypto.randomUUID();
}

export function NewStudentEnrollmentRequestForm({
  enrollmentTypes,
  vacancies,
  loading,
  error,
  onViewRequest,
}: NewStudentEnrollmentRequestFormProps) {
  const [draft, setDraft] = useState<ApplicantDraft>(emptyApplicantDraft);
  const [enrollmentTypeId, setEnrollmentTypeId] = useState('');
  const [vacancyId, setVacancyId] = useState('');
  const [review, setReview] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<string[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<CreatedEnrollmentRequest | null>(null);
  const idempotencyRef = useRef<{ signature: string; key: string } | null>(null);

  const availableVacancies = vacancies.filter((vacancy) => vacancy.hasAvailability);
  const selectedVacancy = vacancies.find((vacancy) => vacancy.id === vacancyId) ?? null;

  function updateDraft(update: (current: ApplicantDraft) => ApplicantDraft) {
    idempotencyRef.current = null;
    setDraft(update);
    setSubmitError(null);
  }

  function validateAndReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = validateNewStudentRequest(vacancyId, enrollmentTypeId, draft);
    setFieldErrors(errors);
    setSubmitError(null);
    if (!errors.length) setReview(true);
  }

  async function submitRequest() {
    const applicant = buildNewStudentApplicant(draft);
    const request = { vacancyId, enrollmentTypeId, applicant };
    const signature = JSON.stringify(request);
    if (idempotencyRef.current?.signature !== signature) {
      idempotencyRef.current = { signature, key: newIdempotencyKey() };
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await createNewStudentEnrollmentRequest(request, idempotencyRef.current.key);
      if (result.status !== 201) throw new Error('Respuesta inesperada del servidor.');
      setCreated(result.request);
    } catch (caught: unknown) {
      setSubmitError(errorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  }

  if (created) {
    return (
      <section className="rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm" aria-live="polite">
        <p className="text-sm font-semibold text-emerald-700">Solicitud registrada correctamente (HTTP 201).</p>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-slate-500">ID de solicitud</dt><dd className="mt-1 break-all font-mono text-slate-800">{created.id}</dd></div>
          <div><dt className="text-slate-500">Estado</dt><dd className="mt-1 font-semibold text-slate-800">{created.status}</dd></div>
        </dl>
        <button type="button" onClick={() => onViewRequest(created.id)} className="mt-5 rounded-xl bg-blue-900 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-800">
          Ver detalle de la solicitud
        </button>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <div className="mb-6">
        <h2 className="text-xl font-bold text-slate-900">Solicitud de matrícula nueva</h2>
        <p className="mt-2 text-sm text-slate-500">Los campos del postulante siguen siendo opcionales según el DTO del backend. No adjuntes archivos en este formulario.</p>
      </div>
      {error && <p role="alert" className="mb-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {submitError && <p role="alert" className="mb-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{submitError}</p>}
      {fieldErrors.length > 0 && <ul role="alert" className="mb-4 list-disc rounded-xl bg-rose-50 p-4 pl-8 text-sm text-rose-700">{fieldErrors.map((item) => <li key={item}>{item}</li>)}</ul>}

      {!review ? (
        <form onSubmit={validateAndReview} className="space-y-7">
          <div className="grid gap-4 md:grid-cols-2">
            <label className="text-sm font-medium text-slate-700">Tipo de matrícula
              <select required value={enrollmentTypeId} onChange={(event) => { idempotencyRef.current = null; setEnrollmentTypeId(event.target.value); }} disabled={loading || enrollmentTypes.length === 0} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-3">
                <option value="">Selecciona un tipo</option>
                {enrollmentTypes.map((type) => <option key={type.id} value={type.id}>{type.displayName}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">Vacante disponible
              <select required value={vacancyId} onChange={(event) => { idempotencyRef.current = null; setVacancyId(event.target.value); }} disabled={loading || availableVacancies.length === 0} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-3">
                <option value="">Selecciona una vacante</option>
                {availableVacancies.map((vacancy) => (
                  <option key={vacancy.id} value={vacancy.id}>
                    {vacancy.educationLevelName} · {vacancy.gradeName} · {vacancy.sectionName} · {vacancy.academicYear} ({vacancy.availableCount} disponibles)
                  </option>
                ))}
              </select>
            </label>
          </div>
          {selectedVacancy && <aside className="rounded-xl bg-blue-50 p-4 text-sm text-blue-950" aria-label="Resumen académico de vacante">
            <p className="font-semibold">Vacante seleccionada</p>
            <p className="mt-1">{selectedVacancy.educationLevelName} · {selectedVacancy.gradeName} · Sección {selectedVacancy.sectionName} · Periodo {selectedVacancy.academicYear}</p>
            <p className="mt-1">Cupos disponibles: {selectedVacancy.availableCount} de {selectedVacancy.capacity}</p>
          </aside>}

          <fieldset>
            <legend className="mb-3 text-base font-semibold text-slate-800">Datos del postulante</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              {applicantTextFields.map((field) => (
                <label key={field.name} className="text-sm font-medium text-slate-700">
                  {field.label}
                  <input
                    type={field.type ?? 'text'}
                    value={draft[field.name]}
                    onChange={(event) => updateDraft((current) => ({ ...current, [field.name]: event.target.value }))}
                    className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-3"
                  />
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="rounded-xl border border-slate-200 p-4">
            <legend className="px-1 text-sm font-semibold text-slate-800">Otros documentos de identidad declarados</legend>
            <p className="mb-3 text-xs text-slate-500">Estos datos son declaraciones; no se adjuntan ni verifican archivos aquí.</p>
            {draft.identityDocuments.map((document, index) => (
              <div key={index} className="mb-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
                <label className="text-xs text-slate-600">Tipo de documento
                  <input value={document.documentType} onChange={(event) => updateDraft((current) => ({ ...current, identityDocuments: current.identityDocuments.map((item, itemIndex) => itemIndex === index ? { ...item, documentType: event.target.value } : item) }))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
                </label>
                <label className="text-xs text-slate-600">Número de documento
                  <input value={document.documentNumber} onChange={(event) => updateDraft((current) => ({ ...current, identityDocuments: current.identityDocuments.map((item, itemIndex) => itemIndex === index ? { ...item, documentNumber: event.target.value } : item) }))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
                </label>
                <button type="button" onClick={() => updateDraft((current) => ({ ...current, identityDocuments: current.identityDocuments.filter((_, itemIndex) => itemIndex !== index) }))} className="self-end rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-600">Quitar</button>
              </div>
            ))}
            <button type="button" onClick={() => updateDraft((current) => ({ ...current, identityDocuments: [...current.identityDocuments, { documentType: '', documentNumber: '' }] }))} className="rounded-lg border border-blue-200 px-3 py-2 text-xs font-semibold text-blue-900">Agregar documento declarado</button>
          </fieldset>

          <fieldset className="rounded-xl border border-slate-200 p-4">
            <legend className="px-1 text-sm font-semibold text-slate-800">Declaración de discapacidad</legend>
            <label className="block text-sm text-slate-700">¿Se declara discapacidad?
              <select value={draft.disabilityDeclared} onChange={(event) => updateDraft((current) => ({ ...current, disabilityDeclared: event.target.value as ApplicantDraft['disabilityDeclared'] }))} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-3 sm:max-w-sm">
                <option value="">Sin declaración</option><option value="true">Sí</option><option value="false">No</option>
              </select>
            </label>
            <p className="mt-3 text-xs text-slate-500">Tipos de sustento declarados; no representan carga ni verificación documental.</p>
            {draft.supportingDocumentTypes.map((documentType, index) => (
              <div key={index} className="mt-3 flex gap-2">
                <input aria-label={`Tipo de documento acreditativo ${index + 1}`} value={documentType} onChange={(event) => updateDraft((current) => ({ ...current, supportingDocumentTypes: current.supportingDocumentTypes.map((item, itemIndex) => itemIndex === index ? event.target.value : item) }))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                <button type="button" onClick={() => updateDraft((current) => ({ ...current, supportingDocumentTypes: current.supportingDocumentTypes.filter((_, itemIndex) => itemIndex !== index) }))} className="rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-600">Quitar</button>
              </div>
            ))}
            <button type="button" onClick={() => updateDraft((current) => ({ ...current, supportingDocumentTypes: [...current.supportingDocumentTypes, ''] }))} className="mt-3 rounded-lg border border-blue-200 px-3 py-2 text-xs font-semibold text-blue-900">Agregar tipo declarado</button>
          </fieldset>

          <button type="submit" disabled={loading} className="rounded-xl bg-blue-900 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">Revisar solicitud</button>
        </form>
      ) : (
        <div>
          <h3 className="text-base font-semibold text-slate-800">Resumen antes del envío</h3>
          <p className="mt-2 text-sm text-slate-600">Tipo: {enrollmentTypes.find((type) => type.id === enrollmentTypeId)?.displayName}</p>
          <p className="mt-1 text-sm text-slate-600">Vacante: {selectedVacancy ? `${selectedVacancy.educationLevelName} · ${selectedVacancy.gradeName} · ${selectedVacancy.sectionName} · ${selectedVacancy.academicYear}` : ''}</p>
          <dl className="mt-4 grid gap-2 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
            {applicantTextFields.filter((field) => draft[field.name].trim()).map((field) => <div key={field.name}><dt className="text-xs text-slate-500">{field.label}</dt><dd className="font-medium text-slate-800">{draft[field.name]}</dd></div>)}
            {draft.identityDocuments.filter((item) => item.documentType.trim() || item.documentNumber.trim()).map((item, index) => <div key={`identity-${index}`}><dt className="text-xs text-slate-500">Documento declarado {index + 1}</dt><dd className="font-medium text-slate-800">{[item.documentType, item.documentNumber].filter(Boolean).join(' · ')}</dd></div>)}
            {draft.disabilityDeclared && <div><dt className="text-xs text-slate-500">Declaración de discapacidad</dt><dd className="font-medium text-slate-800">{draft.disabilityDeclared === 'true' ? 'Sí' : 'No'}</dd></div>}
            {draft.supportingDocumentTypes.filter(Boolean).map((value, index) => <div key={`support-${index}`}><dt className="text-xs text-slate-500">Tipo acreditativo declarado {index + 1}</dt><dd className="font-medium text-slate-800">{value}</dd></div>)}
            {Object.keys(buildNewStudentApplicant(draft)).length === 0 && <p className="text-slate-500">No se ingresaron datos opcionales del postulante.</p>}
          </dl>
          <p className="mt-3 text-xs text-slate-500">El envío no adjunta archivos y no garantiza la asignación de una vacante.</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button type="button" onClick={() => setReview(false)} disabled={submitting} className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700">Volver a editar</button>
            <button type="button" onClick={() => void submitRequest()} disabled={submitting} className="rounded-xl bg-blue-900 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">{submitting ? 'Enviando…' : 'Confirmar y enviar'}</button>
          </div>
        </div>
      )}
    </section>
  );
}
