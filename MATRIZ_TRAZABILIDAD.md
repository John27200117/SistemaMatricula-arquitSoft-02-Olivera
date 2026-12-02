# Matriz maestra de trazabilidad — Sprint 1, Sprint 2 y Sprint 3

**Proyecto:** Sistema de Matrícula y Gestión Académica de la I.E.P. Javier Pérez de Cuéllar  
**Actualizada:** 2026-12-01  
**Propósito:** mantener la relación entre la línea base de Sprint 1, la implementación/evidencia de Sprint 2 y las prioridades de cierre comunicadas para Sprint 3.

## Decisión de alcance registrada — 2026-12-01

Se difiere a una etapa posterior el módulo de inteligencia artificial: **RF10, RF26, AC07/EQ-07 y ADR-004**. La justificación es priorizar la finalización del flujo tradicional de matrícula y su integración de extremo a extremo. Estos elementos **no se eliminan**, permanecen en el backlog y no bloquean la integración actual. No se implementarán proveedores, SDK ni servicios de IA en esta etapa.

Los documentos originales de Sprint 1 son la línea base histórica y no se modifican. Sprint 3 todavía no tiene criterios formales de aceptación ni entregables académicos aprobados; sus prioridades en esta matriz reflejan la orientación de trabajo actual, no una rúbrica oficial.

### Convenciones de estado

- **CUMPLIDO:** existe evidencia verificable suficiente para el alcance indicado.
- **PARCIALMENTE CUMPLIDO:** hay implementación o evidencia, pero falta parte del requisito o una validación reproducible.
- **PENDIENTE:** no se encontró implementación/evidencia suficiente.
- **DIFERIDO:** explícitamente pospuesto; sigue vigente en el backlog.
- **NO VERIFICADO:** el repositorio no permite confirmar el estado.

La mención de código o documentación en la columna de evidencia no significa que todos sus criterios estén satisfechos. No se ejecutaron pruebas para preparar esta matriz. Las seis pruebas reales de integración PostgreSQL reportadas previamente por el usuario no tienen todavía un informe persistente en el repositorio; por ello no se califican aquí como evidencia documental completa.

## Requisitos funcionales y historias de usuario

Los nombres y descripciones de origen corresponden a [RF01–RF26 y su relación con HU01–HU19](sprint-1/01-analisis-de-sistema/03-requisitos-funcionales.md) y a [las historias originales](sprint-1/01-analisis-de-sistema/02-historias-de-usuario.md).

| ID/requisito Sprint 1 | Descripción original / HU relacionada | Entregable Sprint 2 relacionado y estado | Entregable/prioridad Sprint 3 | Evidencia actual | Trabajo pendiente |
|---|---|---|---|---|---|
| RF01 | Registrar y actualizar datos del apoderado y estudiante a cargo. HU01 | SDD de estudiantes y flujo de postulante nuevo — PARCIALMENTE CUMPLIDO | Interfaz del apoderado | `create-new-student-enrollment-request.use-case.ts`; no existe módulo CRUD de estudiantes ni registro completo de cuenta/apoderado | Completar datos/perfil y gestión de estudiantes según alcance confirmado. |
| RF02 | Consultar requisitos, fechas y vacantes por grado y periodo. HU02 | Catálogo y vacantes — PARCIALMENTE CUMPLIDO | Consulta desde interfaz del apoderado | `GET /academic-catalog` y `GET /vacancies` consumidos por frontend; no se encontró consulta completa de fechas y requisitos por formulario | Completar consultas de requisitos/calendario y mostrar filtros/resultados. |
| RF03 | Registrar una solicitud vinculada al estudiante y periodo académico. HU03 | Solicitud tradicional y matrícula nueva — PARCIALMENTE CUMPLIDO | Formulario y recorrido completo de apoderado | Casos de uso tradicionales y `new-student`; el nuevo guarda `EnrollmentRequestApplicant` sin crear `Student` anticipadamente | Conectar formulario y documentar contratos actualizados; evidencia de integración reproducible. |
| RF04 | Adjuntar y consultar los documentos requeridos. HU03 | Modelo/metadatos de documentos — PARCIALMENTE CUMPLIDO | Gestión documental desde ambas interfaces | `RequestDocument` existe; no se encontró carga/descarga de archivos en frontend ni integración de Storage | Implementar almacenamiento privado, carga/consulta autorizada y errores de archivo. |
| RF05 | Consultar estado e historial de una solicitud. HU04 | Consulta propia y detalle/lista administrativa — PARCIALMENTE CUMPLIDO | Seguimiento de solicitud del apoderado | Endpoints `:id/mine`, lista y detalle; pruebas unitarias de consultas | Conectar pantallas y probar el flujo autenticado completo. |
| RF06 | Enviar notificaciones sobre observaciones, cambios de estado y confirmación. HU04 | Fuera de las operaciones actuales — PENDIENTE | Definir si entra en cierre o backlog posterior | No se encontró servicio ni proveedor de notificaciones | Definir canal, eventos, contenido y luego implementar si sigue en alcance. |
| RF07 | Corregir datos observados y presentar subsanación conservando historial. HU05 | Subsanación de postulante nuevo — PARCIALMENTE CUMPLIDO | Formulario de corrección y nueva presentación | `resubmit-enrollment-request.use-case.ts` y `changeHistory` dentro de `submittedData`; documentos no están integrados | Conectar interfaz y actualizar adjuntos una vez exista Storage. |
| RF08 | Generar y descargar constancia con matrícula confirmada. HU06 | No implementado — PENDIENTE | Definir e implementar si forma parte del cierre | No se encontró generador ni endpoint de constancias | Definir formato, contenido y acceso. |
| RF09 | Personal administrativo consulta y revisa solicitudes y documentos. HU07 | Lista y detalle administrativo — PARCIALMENTE CUMPLIDO | Panel administrativo | Endpoints de lista/detalle; todavía no hay pantalla que los consuma ni archivos disponibles | Implementar UI y acceso a los documentos privados. |
| RF10 | Usar IA para revisión preliminar y mostrar inconsistencias. HU07 | **DIFERIDO** — no bloquea el flujo tradicional | Backlog de etapa posterior | No se encontró implementación de IA | Conservar requisito original y retomar únicamente en fase posterior. |
| RF11 | Registrar observaciones e indicar qué información debe corregirse. HU08 | Observación administrativa — PARCIALMENTE CUMPLIDO | UI administrativa y vista para apoderado | Caso de uso y endpoint `observe`; existe consulta propia del expediente | Integrar pantallas y documentos al proceso de corrección. |
| RF12 | Personal autorizado confirma o rechaza con responsable, fecha y motivo. HU08 | Resolución administrativa — PARCIALMENTE CUMPLIDO | Revisión y decisión desde panel | Casos de uso approve/reject y `RequestReview`; autorización por guard | Conectar UI, completar validación E2E de roles y presentar evidencia durable. |
| RF13 | Verificar requisitos y vacantes evitando sobrecupo o matrícula duplicada por estudiante/periodo. HU08 | Aprobación transaccional — PARCIALMENTE CUMPLIDO | Validación de recorrido integrado | Implementación transaccional y restricciones de Prisma/PostgreSQL; se reportaron seis pruebas reales satisfactorias, pero no está el informe persistente | Guardar un informe reproducible de pruebas de requisitos, rollback, identidad y concurrencia. |
| RF14 | Gestionar periodos, fechas, grados, secciones y vacantes. HU09 | Catálogo y administración parcial de secciones/vacantes — PARCIALMENTE CUMPLIDO | Panel administrativo y confirmar alcance académico | Casos de uso de catálogo/secciones/vacantes; no se encontró gestión completa de periodos/fechas | Completar administración que sea necesaria y aprobada. |
| RF15 | Registrar y actualizar cursos y datos de docentes. HU10 | No implementado — PENDIENTE | Alcance Sprint 3 por confirmar | No hay módulo de cursos/docentes | Definir alcance/modelos antes de desarrollar. |
| RF16 | Asignar docentes a cursos y secciones de un periodo. HU10 | No implementado — PENDIENTE | Alcance Sprint 3 por confirmar | No hay entidades/endpoints de asignación | Definir relaciones y permisos. |
| RF17 | Docentes consultan cursos, secciones y estudiantes asignados. HU11 | No implementado — PENDIENTE | Alcance Sprint 3 por confirmar | No hay módulo docente | Definir rol, consultas y datos autorizados. |
| RF18 | Docentes registran y actualizan asistencia. HU12 | No implementado — PENDIENTE | Alcance Sprint 3 por confirmar | No hay módulo de asistencia | Confirmar reglas y alcance académico. |
| RF19 | Registrar y actualizar calificaciones y observaciones académicas. HU13 | No implementado — PENDIENTE | Alcance Sprint 3 por confirmar | No hay módulo de evaluaciones | Confirmar modelo y reglas institucionales. |
| RF20 | Estudiante consulta matrícula, cursos, asistencia, calificaciones y observaciones. HU14 | No implementado — PENDIENTE | Alcance Sprint 3 por confirmar | No hay cuenta/vistas de estudiante conectadas | Definir identidad y permisos del estudiante. |
| RF21 | Apoderado consulta información académica de estudiantes vinculados. HU15 | No implementado — PENDIENTE | Alcance Sprint 3 por confirmar | Existe relación `GuardianStudent`, sin consultas de asistencia/notas | Implementar fuentes académicas y consultas autorizadas si se prioriza. |
| RF22 | Dirección consulta/exporta reportes filtrados por periodo, grado y sección. HU16 | No implementado — PENDIENTE | Alcance Sprint 3 por confirmar | No se encontró módulo de reportes | Definir indicadores, filtros, exportación y permisos. |
| RF23 | Administrador gestiona cuentas, roles y permisos. HU17 | Autorización mínima por rol — PARCIALMENTE CUMPLIDO | Autenticación/autorización y panel | Tablas de roles y guards; no hay endpoints de administración de cuentas/roles | Implementar solo la administración aprobada; completar experiencia de acceso. |
| RF24 | Autenticar y autorizar por rol y relación con la información solicitada. HU17 | Supabase Auth y guards — PARCIALMENTE CUMPLIDO | Login y autorización conectados a la UI | `SupabaseAuthGuard`, `RolesGuard`, comprobaciones de titularidad; no hay login frontend | Integrar sesión/token y verificar casos E2E con roles y recursos reales. |
| RF25 | Administrador configura parámetros generales, incluidos formatos/tamaños documentales. HU18 | No implementado — PENDIENTE | Definir si se requiere en cierre | No se encontró administración general de configuración | Definir parámetros y responsabilidades institucionales. |
| RF26 | Asistente virtual sobre requisitos y pasos de matrícula. HU19 | **DIFERIDO** — no bloquea el flujo tradicional | Backlog de etapa posterior | No se encontró asistente virtual | Conservar el requisito original y retomarlo después. |

## Atributos de calidad y escenarios

Origen: [AC01–AC08](sprint-1/01-analisis-de-sistema/04-atributos-de-calidad.md) y [EQ-01–EQ-08](sprint-1/01-analisis-de-sistema/08-escenarios-atributos-calidad.md).

| ID Sprint 1 | Escenario original | Estado/evidencia Sprint 2 | Prioridad Sprint 3 / pendiente |
|---|---|---|---|
| AC01 / EQ-01 | Rendimiento con mezcla de operaciones y hasta 2.000 VUs; medir VUs, operaciones, RPS, latencia y errores. | PARCIALMENTE CUMPLIDO: k6 solo sobre `/health`, 5/20/50 VUs; no representa matrícula. | Definir parámetros y ejecutar carga representativa; no confundir VUs con RPS. |
| AC02 / EQ-02 | Disponibilidad objetivo 99,5 % durante horario de matrícula. | PENDIENTE: no hay despliegue/monitoreo y periodo de observación que permitan medirlo. | Preparar operación/monitoreo si el objetivo continúa en alcance. |
| AC03 / EQ-03 | Evaluar escalabilidad hasta 2.000 VUs con recursos y perfil documentados. | PENDIENTE: no hay prueba objetivo ni escalado verificado. | Definir infraestructura y perfil de carga. |
| AC04 / EQ-04 | Denegar accesos fuera de rol/relación sin exponer datos ajenos. | PARCIALMENTE CUMPLIDO: guards y pruebas de autorización/titularidad; cobertura E2E integral pendiente. | Integrar login, rutas y pruebas de roles desde frontend. |
| AC05 / EQ-05 | Cambio aislado en módulo y regresión de otras funciones. | PARCIALMENTE CUMPLIDO: estructura modular y suites Jest; no hay evaluación formal completa de dependencias/cobertura. | Mantener pruebas de regresión y revisión arquitectónica. |
| AC06 / EQ-06 | Competencia por última vacante sin sobrecupo ni matrícula duplicada. | PARCIALMENTE CUMPLIDO: hay código transaccional y el usuario reportó prueba PostgreSQL satisfactoria; falta informe reproducible en repo. | Archivar evidencia; repetir solo si cambia lógica o entorno. |
| AC07 / EQ-07 | Continuidad ante fallo/timeout del proveedor IA. | **DIFERIDO** por decisión 2026-12-01; no se implementa ni prueba ahora. | Backlog posterior; no bloquea el sistema tradicional. |
| AC08 / EQ-08 | Al menos 4 de 5 usuarios completan solicitud/documentos en 10 minutos sin ayuda. | PENDIENTE: no hay sesiones, protocolo ni resultados de usabilidad. | Ejecutar cuando exista un flujo frontend completo y accesible. |

## Restricciones y drivers relacionados

Origen: [RC01–RC10](sprint-1/01-analisis-de-sistema/05-restricciones.md) y [DA01–DA09](sprint-1/01-analisis-de-sistema/06-drivers-arquitectonicos.md).

| ID | Estado trazable | Observación / siguiente paso |
|---|---|---|
| RC01–RC04 | PARCIALMENTE CUMPLIDO | Web, REST y backend por capas existen; el frontend solo consume catálogo/vacantes. Git/GitHub está configurado, pero hay cambios locales sin confirmar. |
| RC05 / DA04 | **DIFERIDO** | Incorporación de IA para RF10/RF26 pospuesta; no borrar del backlog. |
| RC06 / DA01 | PENDIENTE | Hay estrategia documentada de caché, sin implementación/medición verificada. |
| RC07 / DA09 | PENDIENTE | No hay despliegue ni proveedor Cloudflare-compatible configurado/verificado. |
| RC08 | PARCIALMENTE CUMPLIDO | Existe SDD antes de la implementación; falta mantener contrato y trazabilidad alineados con código actual. |
| RC09 | PARCIALMENTE CUMPLIDO | Hay Jest, Postman, k6 preliminar y prueba real reportada; faltan evidencia integral reproducible, cobertura, carga objetivo y CI. |
| RC10 / DA05 | PARCIALMENTE CUMPLIDO | Backend cubre parte del proceso; faltan interfaz, almacenamiento de documentos y constancia para completar lo virtual. |
| DA02 | PARCIALMENTE CUMPLIDO | Transacción de aprobación y concurrencia reportada; faltan evidencias archivadas y pruebas de carga. |
| DA03 | PARCIALMENTE CUMPLIDO | Guards/relación implementados; autenticación y autorización UI/API E2E pendientes. |
| DA06 | PARCIALMENTE CUMPLIDO | Health check existe; monitoreo/recuperación operativa no acreditados. |
| DA07–DA08 | PARCIALMENTE CUMPLIDO | REST, módulos y capas presentes; completar front integrado y validar límites de arquitectura. |

## Decisiones arquitectónicas

Origen: [ADR-001–ADR-010](sprint-1/01-analisis-de-sistema/07-decisiones-arquitectonicas.md).

| ADR | Decisión Sprint 1 | Estado y trazabilidad actual |
|---|---|---|
| ADR-001 | Monolito modular | PARCIALMENTE CUMPLIDO: módulos `enrollment` y `health`; módulos funcionales restantes aún no existen. |
| ADR-002 | Clean Architecture | PARCIALMENTE CUMPLIDO: capas, casos de uso y repositorios; requiere revisión sostenida de dependencias. |
| ADR-003 | Estrategia de caché | PENDIENTE: documentada, no implementada. |
| ADR-004 | IA por interfaces/adaptadores | **DIFERIDO** por decisión del 2026-12-01; se conserva íntegra en Sprint 1 y backlog. |
| ADR-005 | Transacciones/concurrencia | PARCIALMENTE CUMPLIDO: implementación y prueba real informada; falta artefacto persistente reproducible y evidencia de carga. |
| ADR-006 | Autorización por rol y relación | PARCIALMENTE CUMPLIDO: guards y verificación de titularidad; falta login frontend y E2E completa. |
| ADR-007 | Estados e historial del trámite | PARCIALMENTE CUMPLIDO: observación/subsanación/decisión e historial; notificaciones y constancia pendientes. |
| ADR-008 | Monitoreo y recuperación | PARCIALMENTE CUMPLIDO: health check; no hay monitoreo operativo o procedimiento de recuperación acreditado. |
| ADR-009 | Capas y REST | PARCIALMENTE CUMPLIDO: API/Swagger y consumo de catálogo/vacantes; faltan flujos frontend completos. |
| ADR-010 | Despliegue compatible con Cloudflare | PENDIENTE: no hay despliegue configurado ni validado. |

## Alcance actual de Sprint 3

Las prioridades comunicadas son: autenticación/autorización, interfaz del apoderado, matrícula nueva, consulta/subsanación, gestión administrativa, documentos, revisión/aprobación/rechazo, integración frontend-backend, despliegue y documentación técnica. Son orientación de trabajo actual; el alcance y los criterios oficiales de Sprint 3 aún requieren aprobación académica.

Documentos de planificación asociados: [README de Sprint 3](sprint-3/README.md), [SDD de Sprint 2](sprint-2/05-especificacion-sdd/README.md) y [plan de pruebas](sprint-2/06-pruebas-y-validacion/plan-de-pruebas.md).
