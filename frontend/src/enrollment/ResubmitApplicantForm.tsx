import { useState, type FormEvent } from 'react';
import type { NewStudentApplicant } from '../services/enrollment-catalog';
import {
  applicantDraftFromData,
  applicantTextFields,
  buildNewStudentApplicantPatch,
} from './new-student-form-model';

export function ResubmitApplicantForm({
  submittedData,
  submitting,
  onSubmit,
  onCancel,
}: {
  submittedData: unknown;
  submitting: boolean;
  onSubmit: (applicant: NewStudentApplicant) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(() => applicantDraftFromData(submittedData));
  const [review, setReview] = useState(false);
  const patch = buildNewStudentApplicantPatch(draft, submittedData);

  function edit(update: (current: ReturnType<typeof applicantDraftFromData>) => ReturnType<typeof applicantDraftFromData>) {
    setDraft(update);
  }

  function openReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setReview(true);
  }

  const changedTextFields = applicantTextFields.filter(({ name }) => Object.hasOwn(patch, name));
  const hasChanges = Object.keys(patch).length > 0;

  return (
    <section className="mt-6 rounded-2xl border border-blue-200 bg-blue-50/50 p-5 sm:p-6">
      <div className="mb-5">
        <h3 className="font-semibold text-blue-950">Subsanar datos del postulante</h3>
        <p className="mt-1 text-sm text-slate-600">Las observaciones son comentarios de texto. Revísalas y modifica los campos que correspondan; el sistema no asigna automáticamente un comentario a un campo.</p>
      </div>
      {!review ? (
        <form onSubmit={openReview} className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            {applicantTextFields.map((field) => (
              <label key={field.name} className="text-sm font-medium text-slate-700">
                {field.label}
                <input
                  type={field.type ?? 'text'}
                  value={draft[field.name]}
                  onChange={(event) => edit((current) => ({ ...current, [field.name]: event.target.value }))}
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-3"
                />
              </label>
            ))}
          </div>

          <fieldset className="rounded-xl border border-slate-200 bg-white p-4">
            <legend className="px-1 text-sm font-semibold text-slate-800">Documentos de identidad declarados</legend>
            <p className="mb-3 text-xs text-slate-500">Se pueden corregir tipo y número. Esta sección no carga ni verifica archivos.</p>
            {draft.identityDocuments.map((document, index) => (
              <div key={index} className="mb-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
                <label className="text-xs text-slate-600">Tipo de documento
                  <input value={document.documentType} onChange={(event) => edit((current) => ({ ...current, identityDocuments: current.identityDocuments.map((item, itemIndex) => itemIndex === index ? { ...item, documentType: event.target.value } : item) }))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
                </label>
                <label className="text-xs text-slate-600">Número de documento
                  <input value={document.documentNumber} onChange={(event) => edit((current) => ({ ...current, identityDocuments: current.identityDocuments.map((item, itemIndex) => itemIndex === index ? { ...item, documentNumber: event.target.value } : item) }))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
                </label>
                <button type="button" onClick={() => edit((current) => ({ ...current, identityDocuments: current.identityDocuments.filter((_, itemIndex) => itemIndex !== index) }))} className="self-end rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-600">Quitar</button>
              </div>
            ))}
            <button type="button" onClick={() => edit((current) => ({ ...current, identityDocuments: [...current.identityDocuments, { documentType: '', documentNumber: '' }] }))} className="rounded-lg border border-blue-200 px-3 py-2 text-xs font-semibold text-blue-900">Agregar documento declarado</button>
          </fieldset>

          <fieldset className="rounded-xl border border-slate-200 bg-white p-4">
            <legend className="px-1 text-sm font-semibold text-slate-800">Declaración de discapacidad</legend>
            <label className="block text-sm text-slate-700">Declaración
              <select value={draft.disabilityDeclared} onChange={(event) => edit((current) => ({ ...current, disabilityDeclared: event.target.value as typeof current.disabilityDeclared }))} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-3 sm:max-w-sm">
                <option value="">Sin modificar la declaración</option><option value="true">Sí</option><option value="false">No</option>
              </select>
            </label>
            <p className="mt-3 text-xs text-slate-500">Los tipos de sustento son declaraciones; no se adjuntan archivos en esta etapa.</p>
            {draft.supportingDocumentTypes.map((documentType, index) => (
              <div key={index} className="mt-3 flex gap-2">
                <input aria-label={`Tipo acreditativo declarado ${index + 1}`} value={documentType} onChange={(event) => edit((current) => ({ ...current, supportingDocumentTypes: current.supportingDocumentTypes.map((item, itemIndex) => itemIndex === index ? event.target.value : item) }))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                <button type="button" onClick={() => edit((current) => ({ ...current, supportingDocumentTypes: current.supportingDocumentTypes.filter((_, itemIndex) => itemIndex !== index) }))} className="rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-600">Quitar</button>
              </div>
            ))}
            <button type="button" onClick={() => edit((current) => ({ ...current, supportingDocumentTypes: [...current.supportingDocumentTypes, ''] }))} className="mt-3 rounded-lg border border-blue-200 px-3 py-2 text-xs font-semibold text-blue-900">Agregar tipo declarado</button>
          </fieldset>

          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={onCancel} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700">Cancelar</button>
            <button type="submit" className="rounded-xl bg-blue-900 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800">Revisar cambios</button>
          </div>
        </form>
      ) : (
        <div>
          <h4 className="font-semibold text-slate-800">Resumen de subsanación</h4>
          {hasChanges ? (
            <dl className="mt-3 grid gap-3 rounded-xl bg-white p-4 text-sm sm:grid-cols-2">
              {changedTextFields.map(({ name, label }) => <div key={name}><dt className="text-xs text-slate-500">{label}</dt><dd className="font-medium text-slate-800">{String(patch[name]) || '(vacío)'}</dd></div>)}
              {Object.hasOwn(patch, 'identityDocuments') && <div><dt className="text-xs text-slate-500">Documentos de identidad declarados</dt><dd className="font-medium text-slate-800">{patch.identityDocuments?.length ?? 0} registro(s)</dd></div>}
              {patch.disability?.declared !== undefined && <div><dt className="text-xs text-slate-500">Declaración de discapacidad</dt><dd className="font-medium text-slate-800">{patch.disability.declared ? 'Sí' : 'No'}</dd></div>}
              {patch.disability?.supportingDocumentTypes && <div><dt className="text-xs text-slate-500">Tipos acreditativos declarados</dt><dd className="font-medium text-slate-800">{patch.disability.supportingDocumentTypes.join(', ') || 'Ninguno'}</dd></div>}
            </dl>
          ) : <p className="mt-3 rounded-xl bg-white p-4 text-sm text-slate-600">No hay cambios en los datos. Puedes volver a revisar o reenviar la solicitud con los datos actuales.</p>}
          <p className="mt-3 text-xs text-slate-500">El historial de cambios lo genera el servidor. No se envían campos de auditoría desde el navegador.</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button type="button" onClick={() => setReview(false)} disabled={submitting} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700">Volver a editar</button>
            <button type="button" onClick={() => onSubmit(patch)} disabled={submitting} className="rounded-xl bg-blue-900 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">{submitting ? 'Reenviando…' : 'Confirmar y reenviar'}</button>
          </div>
        </div>
      )}
    </section>
  );
}
