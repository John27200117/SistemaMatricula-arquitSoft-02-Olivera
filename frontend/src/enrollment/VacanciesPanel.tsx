import type { Vacancy } from '../services/enrollment-catalog';

interface VacanciesPanelProps {
  vacancies: Vacancy[];
  loading: boolean;
  error: string | null;
  selectedVacancyId: string;
  onSelectVacancy: (id: string) => void;
}

export function VacanciesPanel({
  vacancies,
  loading,
  error,
  selectedVacancyId,
  onSelectVacancy,
}: VacanciesPanelProps) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-xl font-bold text-slate-800">Vacantes disponibles</h2>
      <p className="mt-1 text-sm text-slate-500">Disponibilidad informada por el backend.</p>
      {error && <p role="alert" className="mt-4 text-sm text-rose-600">{error}</p>}
      {loading ? (
        <p className="mt-5 text-sm text-slate-500">Cargando vacantes…</p>
      ) : (
        <div className="mt-5 space-y-3">
          {vacancies.map((vacancy) => {
            const selected = vacancy.id === selectedVacancyId;
            return (
              <article
                key={vacancy.id}
                data-vacancy-id={vacancy.id}
                data-period-id={vacancy.periodId}
                data-level-id={vacancy.educationLevelId}
                data-grade-id={vacancy.gradeId}
                data-section-id={vacancy.sectionId}
                className={`rounded-xl border p-4 ${selected ? 'border-blue-400 bg-blue-50/50' : 'border-slate-100'}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-slate-700">
                    {vacancy.educationLevelName} · {vacancy.gradeName} · Sección {vacancy.sectionName}
                  </p>
                  <span className="text-xs text-slate-500">Año académico {vacancy.academicYear}</span>
                </div>
                <p className="mt-2 text-sm text-slate-500">
                  Disponibles: {vacancy.availableCount} de {vacancy.capacity} (ocupadas: {vacancy.occupiedCount})
                </p>
                <button
                  type="button"
                  disabled={!vacancy.hasAvailability}
                  aria-pressed={selected}
                  onClick={() => onSelectVacancy(vacancy.id)}
                  className="mt-3 rounded-lg border border-blue-200 px-3 py-2 text-xs font-semibold text-blue-900 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {selected ? 'Vacante seleccionada' : 'Seleccionar vacante'}
                </button>
              </article>
            );
          })}
          {!error && vacancies.length === 0 && (
            <p className="text-sm text-slate-500">No hay vacantes registradas.</p>
          )}
        </div>
      )}
    </section>
  );
}
