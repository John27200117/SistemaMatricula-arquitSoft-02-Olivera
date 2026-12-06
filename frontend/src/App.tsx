import { lazy, Suspense, useEffect, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  FileText,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  School,
  Users,
  X,
} from 'lucide-react';
import { useAuth, type SupportedRole } from './auth/auth-context';
import { SignInPage } from './auth/SignInPage';
import { apiFetch, ApiError } from './services/api';
import { EnrollmentTypeSelector } from './enrollment/EnrollmentTypeSelector';
import { VacanciesPanel } from './enrollment/VacanciesPanel';
import { NewStudentEnrollmentRequestForm } from './enrollment/NewStudentEnrollmentRequestForm';
import { OwnEnrollmentRequestDetail } from './enrollment/OwnEnrollmentRequestDetail';
import { OwnEnrollmentRequestsPanel } from './enrollment/OwnEnrollmentRequestsPanel';
import { fetchEnrollmentTypes, fetchVacancies, type EnrollmentType, type Vacancy } from './services/enrollment-catalog';

const AdminEnrollmentRequestsPanel = lazy(() => import('./enrollment/admin/AdminEnrollmentRequestsPanel').then((module) => ({ default: module.AdminEnrollmentRequestsPanel })));
const AdminEnrollmentRequestDetail = lazy(() => import('./enrollment/admin/AdminEnrollmentRequestDetail').then((module) => ({ default: module.AdminEnrollmentRequestDetail })));
const AdminHistoricalDisabilityClassificationsPanel = lazy(() => import('./enrollment/admin/AdminHistoricalDisabilityClassificationsPanel').then((module) => ({ default: module.AdminHistoricalDisabilityClassificationsPanel })));

type Section = 'dashboard' | 'solicitudes' | 'estudiantes' | 'vacantes' | 'cronograma' | 'nueva-matricula' | 'detalle-solicitud' | 'expediente-administrativo' | 'clasificacion-historica';

type AcademicCatalog = {
  academicPeriods: { id: string; academicYear: number }[];
  educationLevels: {
    id: string;
    code: string;
    displayName: string;
    sortOrder: number;
    grades: {
      id: string;
      displayName: string;
      sortOrder: number;
      sections: { id: string; displayName: string }[];
    }[];
  }[];
};

function requestErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.status === 401) {
    return 'No se pudo verificar la sesión al consultar este catálogo.';
  }
  if (error instanceof ApiError && error.status === 403) {
    return 'No tienes permiso para consultar esta información.';
  }
  return fallback;
}

const activities = [
  { phase: 'Fase regular', activity: 'Difusión de vacantes', dates: '14 dic – 31 dic', status: 'Programado' },
  { phase: 'Fase regular', activity: 'Presentación de solicitudes', dates: '04 ene – 15 ene', status: 'Programado' },
  { phase: 'Fase regular', activity: 'Revisión de solicitudes', dates: '04 ene – 15 ene', status: 'Programado' },
  { phase: 'Fase regular', activity: 'Asignación de vacantes', dates: '20 ene – 29 ene', status: 'Programado' },
  { phase: 'Fase complementaria', activity: 'Difusión de vacantes', dates: '10 feb – 12 feb', status: 'Programado' },
  { phase: 'Fase complementaria', activity: 'Presentación de solicitudes', dates: '15 feb – 19 feb', status: 'Programado' },
];

const adminNavigation = [
  { id: 'dashboard', label: 'Panel principal', icon: LayoutDashboard },
  { id: 'solicitudes', label: 'Solicitudes', icon: FileText },
  { id: 'clasificacion-historica', label: 'Clasificación histórica', icon: CheckCircle2 },
  { id: 'estudiantes', label: 'Estudiantes', icon: Users },
  { id: 'vacantes', label: 'Vacantes', icon: School },
  { id: 'cronograma', label: 'Cronograma', icon: CalendarDays },
] as const;

const guardianNavigation = [
  { id: 'dashboard', label: 'Inicio', icon: LayoutDashboard },
  { id: 'nueva-matricula', label: 'Nueva matrícula', icon: FileText },
  { id: 'solicitudes', label: 'Mis solicitudes', icon: FileText },
  { id: 'estudiantes', label: 'Mis estudiantes', icon: Users },
  { id: 'vacantes', label: 'Consultar vacantes', icon: School },
  { id: 'cronograma', label: 'Cronograma', icon: CalendarDays },
] as const;

function AuthenticatedApp() {
  const auth = useAuth();
  const [selectedRole, setSelectedRole] = useState<SupportedRole | null>(null);
  const availableRoles = (auth.profile?.roles ?? []).filter(
    (role): role is SupportedRole => role === 'ADMINISTRADOR' || role === 'APODERADO',
  );
  const activeRole = selectedRole && availableRoles.includes(selectedRole)
    ? selectedRole
    : availableRoles.length === 1 ? availableRoles[0] : null;

  if (auth.status === 'configuration-error') {
    return <AccessMessage title="Falta configurar el acceso" message={auth.error ?? 'Configura Supabase para iniciar.'} />;
  }

  if (auth.status === 'loading') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 px-5">
        <div className="flex items-center gap-3 rounded-2xl bg-white px-6 py-5 text-sm font-medium text-slate-600 shadow-sm">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-blue-900 border-t-transparent" aria-hidden="true" />
          Comprobando tu sesión…
        </div>
      </main>
    );
  }

  if (auth.status === 'signed-out') return <SignInPage />;

  if (auth.status === 'unlinked') {
    return <AccessMessage title="Cuenta aún no habilitada" message={auth.error ?? 'No se encontró una cuenta interna asociada.'} onLogout={() => void auth.logout()} />;
  }

  if (auth.status === 'error') {
    return (
      <AccessMessage
        title="No se pudo verificar el acceso"
        message={auth.error ?? 'Comprueba la conexión e inténtalo otra vez.'}
        onRetry={() => void auth.retryProfile()}
        onLogout={() => void auth.logout()}
      />
    );
  }

  if (!auth.profile || availableRoles.length === 0) {
    return <AccessMessage title="Acceso no autorizado" message="Tu cuenta no tiene un rol habilitado para este sistema. No se asignó ningún rol automáticamente." onLogout={() => void auth.logout()} />;
  }

  if (availableRoles.length > 1 && !activeRole) {
    return <RoleChooser roles={availableRoles} onSelect={setSelectedRole} onLogout={() => void auth.logout()} />;
  }

  return (
    <EnrollmentWorkspace
      role={activeRole ?? availableRoles[0]}
      roles={availableRoles}
      email={auth.session?.user.email ?? ''}
      onChangeRole={setSelectedRole}
      onLogout={() => void auth.logout()}
    />
  );
}

function AccessMessage({
  title,
  message,
  onRetry,
  onLogout,
}: {
  title: string;
  message: string;
  onRetry?: () => void;
  onLogout?: () => void;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-5">
      <section className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-8 shadow-lg sm:p-10">
        <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
          <GraduationCap size={25} aria-hidden="true" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">{title}</h1>
        <p role="alert" className="mt-3 text-sm leading-relaxed text-slate-600">{message}</p>
        <div className="mt-7 flex flex-wrap gap-3">
          {onRetry && <button onClick={onRetry} className="rounded-xl bg-blue-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800">Reintentar</button>}
          {onLogout && <button onClick={onLogout} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cerrar sesión</button>}
        </div>
      </section>
    </main>
  );
}

function RoleChooser({ roles, onSelect, onLogout }: {
  roles: SupportedRole[];
  onSelect: (role: SupportedRole) => void;
  onLogout: () => void;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-5">
      <section className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-8 shadow-lg sm:p-10">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-700">I.E.P. Javier Pérez de Cuéllar</p>
        <h1 className="mt-3 text-2xl font-bold text-slate-900">Elige el espacio de trabajo</h1>
        <p className="mt-2 text-sm text-slate-500">La cuenta tiene más de un rol asignado. Selecciona el espacio que quieres abrir.</p>
        <div className="mt-6 grid gap-3">
          {roles.map((role) => (
            <button key={role} onClick={() => onSelect(role)} className="rounded-xl border border-slate-200 p-4 text-left hover:border-blue-400 hover:bg-blue-50">
              <span className="font-semibold text-slate-800">{role === 'ADMINISTRADOR' ? 'Administración' : 'Apoderado'}</span>
              <span className="mt-1 block text-xs text-slate-500">Acceso concedido por el rol registrado en el sistema.</span>
            </button>
          ))}
        </div>
        <button onClick={onLogout} className="mt-6 text-sm font-semibold text-slate-500 hover:text-slate-800">Cerrar sesión</button>
      </section>
    </main>
  );
}

function EnrollmentWorkspace({ role, roles, email, onChangeRole, onLogout }: {
  role: SupportedRole;
  roles: SupportedRole[];
  email: string;
  onChangeRole: (role: SupportedRole | null) => void;
  onLogout: () => void;
}) {
  const [activeSection, setActiveSection] = useState<Section>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [academicCatalog, setAcademicCatalog] = useState<AcademicCatalog | null>(null);
  const [vacancies, setVacancies] = useState<Vacancy[]>([]);
  const [enrollmentTypes, setEnrollmentTypes] = useState<EnrollmentType[]>([]);
  const [selectedEnrollmentTypeId, setSelectedEnrollmentTypeId] = useState('');
  const [selectedVacancyId, setSelectedVacancyId] = useState('');
  const [currentRequestId, setCurrentRequestId] = useState<string | null>(null);
  const [currentAdminRequestId, setCurrentAdminRequestId] = useState<string | null>(null);
  const [adminDetailReturnSection, setAdminDetailReturnSection] = useState<Section>('solicitudes');
  const [currentRequestJustCreated, setCurrentRequestJustCreated] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [vacancyError, setVacancyError] = useState<string | null>(null);
  const [enrollmentTypesError, setEnrollmentTypesError] = useState<string | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const navigation = role === 'ADMINISTRADOR' ? adminNavigation : guardianNavigation;
  const activeTitle = activeSection === 'expediente-administrativo'
    ? 'Expediente administrativo'
    : navigation.find((item) => item.id === activeSection)?.label ?? 'Inicio';

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([
      apiFetch<AcademicCatalog>('/academic-catalog'),
      fetchVacancies(),
      fetchEnrollmentTypes(),
    ])
      .then(([catalogResult, vacanciesResult, enrollmentTypesResult]) => {
        if (cancelled) return;
        if (catalogResult.status === 'fulfilled') {
          setAcademicCatalog(catalogResult.value);
        } else {
          setCatalogError(requestErrorMessage(catalogResult.reason, 'No se pudo cargar el catálogo académico.'));
        }
        if (vacanciesResult.status === 'fulfilled') {
          setVacancies(vacanciesResult.value);
        } else {
          setVacancyError(requestErrorMessage(vacanciesResult.reason, 'No se pudieron cargar las vacantes.'));
        }
        if (enrollmentTypesResult.status === 'fulfilled') {
          setEnrollmentTypes(enrollmentTypesResult.value);
        } else {
          setEnrollmentTypesError(requestErrorMessage(enrollmentTypesResult.reason, 'No se pudieron cargar los tipos de matrícula.'));
        }
      })
      .finally(() => {
        if (!cancelled) setCatalogLoading(false);
      });

    return () => { cancelled = true; };
  }, []);

  function navigate(section: Section) {
    setActiveSection(section);
    setSidebarOpen(false);
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      {sidebarOpen && <button aria-label="Cerrar menú" className="fixed inset-0 z-40 bg-slate-950/40 lg:hidden" onClick={() => setSidebarOpen(false)} />}
      <aside className={`fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-slate-200 bg-white transition-transform lg:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex items-center gap-3 border-b border-slate-100 px-6 py-6">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-blue-900 text-white"><GraduationCap size={27} /></div>
          <div className="min-w-0"><p className="text-sm font-bold leading-tight text-blue-950">I.E.P. Javier Pérez</p><p className="mt-1 text-xs text-slate-500">de Cuéllar</p></div>
          <button aria-label="Cerrar menú" className="ml-auto rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden" onClick={() => setSidebarOpen(false)}><X size={19} /></button>
        </div>
        <div className="px-5 pt-7">
          <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">{role === 'ADMINISTRADOR' ? 'Administración' : 'Espacio del apoderado'}</p>
          <nav className="space-y-1" aria-label="Navegación principal">
            {navigation.map((item) => {
              const Icon = item.icon;
              const selected = activeSection === item.id;
              return <button key={item.id} onClick={() => navigate(item.id)} aria-current={selected ? 'page' : undefined} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-medium transition ${selected ? 'bg-blue-50 text-blue-900' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900'}`}><Icon size={19} />{item.label}{selected && <span className="ml-auto h-2 w-2 rounded-full bg-blue-700" />}</button>;
            })}
          </nav>
        </div>
        <div className="mt-auto p-5"><div className="rounded-2xl bg-blue-950 p-4 text-white"><div className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl bg-white/10"><GraduationCap size={20} /></div><p className="text-sm font-semibold">Educación con valores</p><p className="mt-2 text-xs leading-relaxed text-blue-100/75">Sistema de gestión de matrícula</p></div></div>
      </aside>

      <main className="min-h-screen lg:pl-72">
        <header className="sticky top-0 z-30 flex min-h-[76px] items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button aria-label="Abrir menú" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setSidebarOpen(true)}><Menu size={22} /></button>
            <div className="min-w-0"><p className="text-xs text-slate-400">{role === 'ADMINISTRADOR' ? 'Espacio administrativo' : 'Portal del apoderado'}</p><h1 className="truncate text-lg font-bold text-slate-800">{activeTitle}</h1></div>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-4">
            {roles.length > 1 && <label className="sr-only" htmlFor="role-switch">Cambiar espacio</label>}
            {roles.length > 1 && <select id="role-switch" value={role} onChange={(event) => { setActiveSection('dashboard'); onChangeRole(event.target.value as SupportedRole); }} className="max-w-36 rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs font-semibold text-slate-700 sm:max-w-none"><option value="ADMINISTRADOR">Administrador</option><option value="APODERADO">Apoderado</option></select>}
            <div className="hidden max-w-52 text-right sm:block"><p className="truncate text-xs font-semibold text-slate-700">{email || 'Usuario autenticado'}</p><p className="text-[10px] text-slate-400">{role}</p></div>
            <button onClick={onLogout} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50" aria-label="Cerrar sesión"><LogOut size={16} /><span className="hidden sm:inline">Salir</span></button>
          </div>
        </header>

        <div className="mx-auto max-w-[1500px] p-4 sm:p-8">
          {activeSection === 'dashboard' && (
            <>
              <section className="relative overflow-hidden rounded-3xl bg-blue-950 px-6 py-8 text-white sm:px-9 sm:py-10">
                <div className="relative z-10 max-w-2xl"><div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-medium text-blue-100"><GraduationCap size={14} />Gestión académica y de matrícula</div><h2 className="text-2xl font-bold leading-tight sm:text-3xl">{role === 'ADMINISTRADOR' ? 'Bienvenido al espacio administrativo' : 'Bienvenido al portal del apoderado'}</h2><p className="mt-3 max-w-xl text-sm leading-relaxed text-blue-100/80">Consulta la información disponible para tu cuenta. Las operaciones protegidas se verifican nuevamente en el servidor.</p><button onClick={() => navigate(role === 'ADMINISTRADOR' ? 'solicitudes' : 'vacantes')} className="mt-6 inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-blue-950 transition hover:bg-blue-50"><ClipboardList size={17} />{role === 'ADMINISTRADOR' ? 'Ver solicitudes' : 'Consultar vacantes'}</button></div>
                <div className="pointer-events-none absolute -right-16 -top-28 h-80 w-80 rounded-full border-[35px] border-white/[0.04]" /><div className="pointer-events-none absolute right-12 top-10 hidden opacity-10 md:block"><School size={190} strokeWidth={0.8} /></div>
              </section>
              {role === 'ADMINISTRADOR' && <section className="mt-8"><div className="mb-4"><h2 className="text-base font-bold text-slate-800">Resumen general</h2><p className="mt-1 text-xs text-slate-400">Indicadores todavía no conectados</p></div><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[{ label: 'Solicitudes recibidas', icon: FileText }, { label: 'En revisión', icon: ClipboardList }, { label: 'Vacantes disponibles', icon: School }, { label: 'Matrículas confirmadas', icon: CheckCircle2 }].map(({ label, icon: Icon }) => <div key={label} className="rounded-2xl border border-slate-200 bg-white p-5"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><Icon size={20} /></div><p className="mt-5 text-2xl font-bold text-slate-400">—</p><p className="mt-1 text-xs font-medium text-slate-500">{label}</p></div>)}</div></section>}
              <CatalogPanel catalog={academicCatalog} loading={catalogLoading} error={catalogError} />
              <section className="mt-6 grid gap-4 sm:grid-cols-2"><QuickLink icon={School} title="Consultar vacantes" description="Revisar disponibilidad publicada" onClick={() => navigate('vacantes')} /><QuickLink icon={role === 'ADMINISTRADOR' ? FileText : ClipboardList} title={role === 'ADMINISTRADOR' ? 'Solicitudes' : 'Mis solicitudes'} description="La conexión de esta vista está pendiente" onClick={() => navigate('solicitudes')} /></section>
            </>
          )}

          {activeSection === 'vacantes' && (
            <div className="space-y-5">
              {role === 'APODERADO' && (
                <EnrollmentTypeSelector
                  enrollmentTypes={enrollmentTypes}
                  value={selectedEnrollmentTypeId}
                  onChange={setSelectedEnrollmentTypeId}
                  loading={catalogLoading}
                  error={enrollmentTypesError}
                />
              )}
              <VacanciesPanel
                vacancies={vacancies}
                loading={catalogLoading}
                error={vacancyError}
                selectedVacancyId={selectedVacancyId}
                onSelectVacancy={setSelectedVacancyId}
              />
            </div>
          )}
          {activeSection === 'nueva-matricula' && role === 'APODERADO' && (
            <NewStudentEnrollmentRequestForm
              enrollmentTypes={enrollmentTypes}
              vacancies={vacancies}
              loading={catalogLoading}
              error={enrollmentTypesError || vacancyError}
              onViewRequest={(requestId) => {
                setCurrentRequestId(requestId);
                setCurrentRequestJustCreated(true);
                navigate('detalle-solicitud');
              }}
            />
          )}
          {activeSection === 'solicitudes' && role === 'APODERADO' && (
            <OwnEnrollmentRequestsPanel
              onViewRequest={(requestId) => {
                setCurrentRequestId(requestId);
                setCurrentRequestJustCreated(false);
                navigate('detalle-solicitud');
              }}
              onCreateNew={() => navigate('nueva-matricula')}
            />
          )}
          {activeSection === 'solicitudes' && role === 'ADMINISTRADOR' && (
            <Suspense fallback={<p className="rounded-xl bg-white p-6 text-sm text-slate-600">Cargando bandeja administrativa…</p>}>
              <AdminEnrollmentRequestsPanel onViewRequest={(requestId) => { setCurrentAdminRequestId(requestId); setAdminDetailReturnSection('solicitudes'); navigate('expediente-administrativo'); }} />
            </Suspense>
          )}
          {activeSection === 'clasificacion-historica' && role === 'ADMINISTRADOR' && (
            <Suspense fallback={<p role="status" className="rounded-xl bg-white p-6 text-sm text-slate-600">Cargando clasificación histórica…</p>}>
              <AdminHistoricalDisabilityClassificationsPanel
                periods={academicCatalog?.academicPeriods ?? []}
                periodsLoading={catalogLoading}
                periodsError={catalogError}
                onOpenRequest={(requestId) => { setCurrentAdminRequestId(requestId); setAdminDetailReturnSection('clasificacion-historica'); navigate('expediente-administrativo'); }}
              />
            </Suspense>
          )}
          {activeSection === 'expediente-administrativo' && role === 'ADMINISTRADOR' && currentAdminRequestId && (
            <Suspense fallback={<p className="rounded-xl bg-white p-6 text-sm text-slate-600">Cargando expediente…</p>}>
              <AdminEnrollmentRequestDetail requestId={currentAdminRequestId} onBack={() => navigate(adminDetailReturnSection)} />
            </Suspense>
          )}
          {activeSection === 'detalle-solicitud' && role === 'APODERADO' && currentRequestId && (
            <OwnEnrollmentRequestDetail
              key={currentRequestId}
              requestId={currentRequestId}
              justCreated={currentRequestJustCreated}
              onBack={() => navigate('solicitudes')}
            />
          )}
          {activeSection === 'estudiantes' && <PendingPanel title={activeTitle} />}
          {activeSection === 'cronograma' && <SchedulePanel />}

          <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 py-5 text-[11px] text-slate-400"><p>© Sistema de matrícula — I.E.P. Javier Pérez de Cuéllar</p><p>Autenticación Supabase · Autorización backend</p></footer>
        </div>
      </main>
    </div>
  );
}

function CatalogPanel({ catalog, loading, error }: { catalog: AcademicCatalog | null; loading: boolean; error: string | null }) {
  return <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><div className="mb-5"><h2 className="font-bold text-slate-800">Niveles educativos</h2><p className="mt-1 text-xs text-slate-400">Catálogo consultado desde el backend</p></div>{error && <p role="alert" className="mb-3 text-sm text-rose-600">{error}</p>}{loading ? <p className="text-sm text-slate-500">Cargando catálogo académico…</p> : catalog?.educationLevels.length ? <div className="grid gap-3 md:grid-cols-2">{catalog.educationLevels.map((level) => <article key={level.id} className="rounded-xl border border-slate-100 p-4"><p className="font-semibold text-slate-700">{level.displayName}</p><p className="mt-1 text-xs leading-relaxed text-slate-500">{level.grades.map((grade) => grade.displayName).join(' · ')}</p></article>)}</div> : <p className="text-sm text-slate-500">No hay niveles académicos registrados.</p>}</section>;
}

function PendingPanel({ title }: { title: string }) {
  return <section className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm"><div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-800"><FileText size={23} /></div><h2 className="mt-5 text-xl font-bold text-slate-800">{title}</h2><div className="mt-5 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-5"><p className="text-sm font-semibold text-slate-600">Conexión pendiente</p><p className="mt-1 text-xs leading-relaxed text-slate-500">Esta vista todavía no consulta solicitudes o estudiantes desde el backend.</p></div></section>;
}

function SchedulePanel() {
  return <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><h2 className="text-xl font-bold text-slate-800">Cronograma</h2><p className="mt-1 text-xs text-amber-700">Contenido demostrativo definido en la interfaz; no se consulta al backend.</p><div className="mt-5 space-y-3">{activities.map((activity) => <article key={`${activity.phase}-${activity.activity}`} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 p-4"><div><p className="text-[10px] font-semibold uppercase tracking-wide text-blue-700">{activity.phase}</p><p className="mt-1 text-sm font-semibold text-slate-700">{activity.activity}</p></div><span className="text-xs font-medium text-slate-500">{activity.dates}</span></article>)}</div></section>;
}

function QuickLink({ icon: Icon, title, description, onClick }: { icon: typeof School; title: string; description: string; onClick: () => void }) {
  return <button onClick={onClick} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-blue-200 hover:bg-blue-50/50"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><Icon size={20} /></span><span><span className="block text-sm font-semibold text-slate-700">{title}</span><span className="mt-1 block text-[11px] text-slate-400">{description}</span></span><ChevronDown className="ml-auto -rotate-90 text-slate-300" size={16} /></button>;
}

export default function App() {
  return <AuthenticatedApp />;
}
