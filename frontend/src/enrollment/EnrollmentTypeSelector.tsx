import type { EnrollmentType } from '../services/enrollment-catalog';

interface EnrollmentTypeSelectorProps {
  enrollmentTypes: EnrollmentType[];
  value: string;
  onChange: (id: string) => void;
  loading: boolean;
  error: string | null;
}

export function EnrollmentTypeSelector({
  enrollmentTypes,
  value,
  onChange,
  loading,
  error,
}: EnrollmentTypeSelectorProps) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <label htmlFor="enrollment-type" className="block font-bold text-slate-800">
        Tipo de matrícula
      </label>
      <p className="mt-1 text-xs text-slate-500">
        Tipos activos recibidos del backend; el registro de solicitudes se integrará después.
      </p>
      {error && <p role="alert" className="mt-3 text-sm text-rose-600">{error}</p>}
      <select
        id="enrollment-type"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={loading || enrollmentTypes.length === 0}
        className="mt-4 w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-700 disabled:bg-slate-50 sm:max-w-md"
      >
        <option value="">{loading ? 'Cargando tipos…' : 'Selecciona un tipo'}</option>
        {enrollmentTypes.map((type) => (
          <option key={type.id} value={type.id}>
            {type.displayName}
          </option>
        ))}
      </select>
      {!loading && !error && enrollmentTypes.length === 0 && (
        <p className="mt-3 text-sm text-slate-500">No hay tipos de matrícula activos.</p>
      )}
    </section>
  );
}
