import { useEffect, useMemo, useState } from 'react';
import { ApiError } from '../../services/api';
import {
  fetchAdminEnrollmentRequests,
  type AdminEnrollmentRequestSummary,
} from '../../services/enrollment-catalog';

const statusStyles: Record<string, string> = {
  PENDIENTE: 'bg-slate-100 text-slate-700',
  EN_REVISION: 'bg-blue-100 text-blue-800',
  OBSERVADA: 'bg-amber-100 text-amber-900',
  APROBADA: 'bg-emerald-100 text-emerald-800',
  RECHAZADA: 'bg-rose-100 text-rose-800',
};

const statusLabels: Record<string, string> = {
  PENDIENTE: 'Pendiente',
  EN_REVISION: 'En revisión',
  OBSERVADA: 'Observada',
  APROBADA: 'Aprobada',
  RECHAZADA: 'Rechazada',
};

function displayName(request: AdminEnrollmentRequestSummary): string {
  const applicantName = request.applicant?.name?.trim();
  if (applicantName) return applicantName;
  const studentName = [
    request.student?.givenNames,
    request.student?.paternalSurname,
    request.student?.maternalSurname,
  ].filter((part): part is string => Boolean(part?.trim())).map((part) => part.trim()).join(' ');
  return studentName || 'Nombre no disponible';
}

function displayKind(kind: string | null): string {
  if (kind === 'NEW_STUDENT') return 'Matrícula nueva';
  if (kind === 'RATIFICATION') return 'Ratificación';
  if (kind === 'TRANSFER') return 'Traslado';
  return kind ?? 'Sin clasificación';
}

function displayDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Fecha no disponible' : date.toLocaleString('es-PE');
}

function requestError(error: unknown): string {
  if (error instanceof ApiError && error.status === 401) return 'La sesión venció o no se pudo validar. Inicia sesión nuevamente.';
  if (error instanceof ApiError && error.status === 403) return 'Tu cuenta no tiene permiso para ver la bandeja administrativa.';
  if (error instanceof ApiError) return `No se pudo cargar la bandeja (HTTP ${error.status}).`;
  return 'No se pudo conectar con el backend. Comprueba la conexión e inténtalo nuevamente.';
}

export function AdminEnrollmentRequestsPanel({ onViewRequest }: {
  onViewRequest: (requestId: string) => void;
}) {
  const [requests, setRequests] = useState<AdminEnrollmentRequestSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [kindFilter, setKindFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let active = true;
    void fetchAdminEnrollmentRequests()
      .then((result) => { if (active) setRequests(result); })
      .catch((caught: unknown) => { if (active) setError(requestError(caught)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reloadCount]);

  const filteredRequests = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('es');
    return requests.filter((request) => {
      if (statusFilter !== 'ALL' && request.status !== statusFilter) return false;
      if (kindFilter !== 'ALL' && request.requestKind !== kindFilter) return false;
      if (!query) return true;
      return request.id.toLocaleLowerCase('es').includes(query)
        || displayName(request).toLocaleLowerCase('es').includes(query);
    });
  }, [requests, statusFilter, kindFilter, search]);

  function retry() {
    setLoading(true);
    setError(null);
    setReloadCount((count) => count + 1);
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8" aria-live="polite">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Solicitudes de matrícula</h2>
          <p className="mt-1 text-sm text-slate-500">Bandeja administrativa · {requests.length} solicitudes recuperadas</p>
        </div>
        <button type="button" onClick={retry} disabled={loading} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          Actualizar
        </button>
      </header>

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="text-xs font-semibold text-slate-600">
          Estado
          <select aria-label="Filtrar por estado" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal">
            <option value="ALL">Todos</option>
            {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600">
          Modalidad
          <select aria-label="Filtrar por modalidad" value={kindFilter} onChange={(event) => setKindFilter(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal">
            <option value="ALL">Todas</option>
            <option value="NEW_STUDENT">Matrícula nueva</option>
            <option value="RATIFICATION">Ratificación</option>
            <option value="TRANSFER">Traslado</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600 sm:col-span-2 lg:col-span-1">
          Buscar por nombre o ID
          <input aria-label="Buscar por nombre o ID" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nombre o identificador" className="mt-1 block w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal" />
        </label>
      </div>
      <p className="mt-3 text-xs text-slate-500">Los filtros se aplican localmente a las solicitudes cargadas; no consultan filtros en el servidor. {filteredRequests.length} resultado(s).</p>

      {loading && <p className="mt-6 rounded-xl bg-slate-50 p-5 text-sm text-slate-600">Cargando solicitudes…</p>}
      {!loading && error && (
        <div className="mt-6 rounded-xl border border-rose-100 bg-rose-50 p-5 text-sm text-rose-900">
          <p role="alert">{error}</p>
          <button type="button" onClick={retry} className="mt-3 font-semibold underline">Reintentar</button>
        </div>
      )}
      {!loading && !error && requests.length === 0 && (
        <div className="mt-6 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center">
          <p className="font-semibold text-slate-700">No hay solicitudes registradas.</p>
          <p className="mt-1 text-sm text-slate-500">Cuando se presenten solicitudes, aparecerán en esta bandeja.</p>
        </div>
      )}
      {!loading && !error && requests.length > 0 && filteredRequests.length === 0 && (
        <div className="mt-6 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-600">No hay resultados para estos filtros.</div>
      )}
      {!loading && !error && filteredRequests.length > 0 && (
        <>
          <div className="mt-6 hidden overflow-x-auto rounded-xl border border-slate-200 md:block">
            <table className="min-w-[1050px] w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="px-4 py-3">Solicitud</th><th className="px-4 py-3">Postulante / estudiante</th><th className="px-4 py-3">Modalidad</th><th className="px-4 py-3">Estado</th><th className="px-4 py-3">Recepción</th><th className="px-4 py-3">Actualización</th><th className="px-4 py-3">Referencias académicas</th><th className="px-4 py-3">Acción</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRequests.map((request) => <tr key={request.id} className="align-top hover:bg-slate-50/70">
                  <td className="max-w-56 break-all px-4 py-4 font-mono text-xs text-slate-700">{request.id}</td>
                  <td className="px-4 py-4 font-medium text-slate-800">{displayName(request)}</td>
                  <td className="px-4 py-4">{displayKind(request.requestKind)}</td>
                  <td className="px-4 py-4"><StatusBadge status={request.status} /></td>
                  <td className="px-4 py-4 whitespace-nowrap">{displayDate(request.createdAt)}</td>
                  <td className="px-4 py-4 whitespace-nowrap">{displayDate(request.updatedAt)}</td>
                  <td className="max-w-64 px-4 py-4 text-xs text-slate-600"><Identifier label="Periodo" value={request.periodId} /><Identifier label="Vacante" value={request.vacancyId} /><Identifier label="Requisitos" value={request.requirementSetId} /></td>
                  <td className="px-4 py-4"><button type="button" onClick={() => onViewRequest(request.id)} className="whitespace-nowrap rounded-lg bg-blue-900 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800">Ver expediente</button></td>
                </tr>)}
              </tbody>
            </table>
          </div>
          <ul className="mt-6 space-y-3 md:hidden">
            {filteredRequests.map((request) => <li key={request.id} className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-start justify-between gap-3"><h3 className="font-semibold text-slate-900">{displayName(request)}</h3><StatusBadge status={request.status} /></div>
              <p className="mt-2 text-xs text-slate-600">{displayKind(request.requestKind)}</p>
              <p className="mt-1 break-all font-mono text-[11px] text-slate-500">ID: {request.id}</p>
              <p className="mt-3 text-xs text-slate-600">Recepción: {displayDate(request.createdAt)}</p>
              <p className="mt-1 text-xs text-slate-600">Actualización: {displayDate(request.updatedAt)}</p>
              <div className="mt-3 rounded-lg bg-slate-50 p-3 text-[11px] text-slate-600"><Identifier label="Periodo" value={request.periodId} /><Identifier label="Vacante" value={request.vacancyId} /><Identifier label="Requisitos" value={request.requirementSetId} /></div>
              <button type="button" onClick={() => onViewRequest(request.id)} className="mt-4 w-full rounded-lg bg-blue-900 px-3 py-2.5 text-sm font-semibold text-white">Ver expediente</button>
            </li>)}
          </ul>
        </>
      )}
    </section>
  );
}

function StatusBadge({ status }: { status: string }) {
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyles[status] ?? 'bg-slate-100 text-slate-700'}`}>{statusLabels[status] ?? status}</span>;
}

function Identifier({ label, value }: { label: string; value: string }) {
  return <p className="break-all"><span className="font-semibold">{label}:</span> {value}</p>;
}
