import { useEffect, useState } from 'react';
import { ApiError } from '../services/api';
import { fetchOwnEnrollmentRequests, type OwnEnrollmentRequestSummary } from '../services/enrollment-catalog';

const statusPresentation: Record<string, { label: string; classes: string }> = {
  PENDIENTE: { label: 'Pendiente', classes: 'bg-slate-100 text-slate-700' },
  EN_REVISION: { label: 'En revisión', classes: 'bg-blue-100 text-blue-800' },
  OBSERVADA: { label: 'Observada', classes: 'bg-amber-100 text-amber-900' },
  APROBADA: { label: 'Aprobada', classes: 'bg-emerald-100 text-emerald-800' },
  RECHAZADA: { label: 'Rechazada', classes: 'bg-rose-100 text-rose-800' },
};

function requestError(error: unknown): string {
  if (error instanceof ApiError && error.status === 401) return 'La sesión venció. Inicia sesión nuevamente.';
  if (error instanceof ApiError && error.status === 403) return 'Tu cuenta no tiene permiso para consultar sus solicitudes.';
  return 'No se pudo cargar el historial. Comprueba tu conexión e inténtalo nuevamente.';
}

export function OwnEnrollmentRequestsPanel({
  onViewRequest,
  onCreateNew,
}: {
  onViewRequest: (requestId: string) => void;
  onCreateNew: () => void;
}) {
  const [requests, setRequests] = useState<OwnEnrollmentRequestSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void fetchOwnEnrollmentRequests()
      .then((result) => { if (!cancelled) { setRequests(result); setError(null); } })
      .catch((caught: unknown) => { if (!cancelled) setError(requestError(caught)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [reloadToken]);

  function retry() {
    setLoading(true);
    setError(null);
    setReloadToken((current) => current + 1);
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8" aria-live="polite">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Mis solicitudes</h2>
          <p className="mt-1 text-sm text-slate-500">Historial de solicitudes asociadas a tu cuenta.</p>
        </div>
        <button type="button" onClick={retry} disabled={loading} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">
          Actualizar
        </button>
      </div>
      {loading && <p className="mt-6 text-sm text-slate-500">Cargando tus solicitudes…</p>}
      {!loading && error && <div className="mt-6 rounded-xl bg-rose-50 p-4 text-sm text-rose-800"><p role="alert">{error}</p><button type="button" onClick={retry} className="mt-3 font-semibold underline">Reintentar</button></div>}
      {!loading && !error && requests.length === 0 && (
        <div className="mt-6 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center">
          <p className="font-semibold text-slate-700">Todavía no tienes solicitudes.</p>
          <p className="mt-1 text-sm text-slate-500">Cuando registres una, aparecerá aquí.</p>
          <button type="button" onClick={onCreateNew} className="mt-4 rounded-xl bg-blue-900 px-4 py-3 text-sm font-semibold text-white">Iniciar matrícula nueva</button>
        </div>
      )}
      {!loading && !error && requests.length > 0 && (
        <ul className="mt-6 space-y-3">
          {requests.map((item) => {
            const presentation = statusPresentation[item.status] ?? { label: item.status, classes: 'bg-slate-100 text-slate-700' };
            const personName = item.applicant?.name ?? item.student?.name;
            return (
              <li key={item.id} className="rounded-xl border border-slate-100 p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-800">{personName || 'Postulante / estudiante'}</p>
                    <p className="mt-1 text-sm text-slate-500">{item.educationLevelName} · {item.gradeName} · Sección {item.sectionName} · {item.academicYear}</p>
                    <p className="mt-1 text-xs text-slate-500">Creada: {new Date(item.createdAt).toLocaleString()}</p>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${presentation.classes}`}>
                    {presentation.label}
                  </span>
                </div>
                <button type="button" onClick={() => onViewRequest(item.id)} className="mt-4 rounded-lg border border-blue-200 px-3 py-2 text-xs font-semibold text-blue-900 hover:bg-blue-50">
                  Consultar detalle
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
