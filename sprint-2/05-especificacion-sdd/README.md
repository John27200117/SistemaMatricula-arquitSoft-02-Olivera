# Sprint 2 — Especificación SDD y estado implementado

**Actualizado:** 2026-12-03. Esta documentación conserva el diseño original del sprint y distingue implementación de evidencia. La línea base histórica de Sprint 1 no se modifica. La [matriz maestra](../../MATRIZ_TRAZABILIDAD.md) registra estado, evidencia y limitación para cada identificador.

## Arquitectura actual

- Frontend: React, Vite, TypeScript y Tailwind CSS.
- Backend: NestJS/TypeScript, API REST, monolito modular y capas inspiradas en Clean Architecture.
- Persistencia: PostgreSQL 16 y Prisma ORM 7; PostgreSQL es fuente de verdad.
- Autenticación: Supabase Auth; NestJS valida identidad, roles internos y titularidad.
- Documentos: Supabase Storage privado para binarios; PostgreSQL conserva metadatos, intents, versiones e historial.
- Caché: Redis best-effort para tipos de matrícula, catálogo académico y secciones; TTL de 300 segundos, fallback a PostgreSQL e invalidación tras crear sección.

## Estado de implementación

| Área | Estado observado en código/documentación | Límite de evidencia |
|---|---|---|
| Backend/API | Catálogos, tipos, vacantes/secciones, solicitudes tradicional y NEW_STUDENT, consultas propias/administrativas, subsanación, revisión, observación, aprobación/rechazo y operaciones documentales. | Contratos vigentes: [`contratos-api.md`](contratos-api.md). No se ejecutó el backend en esta actualización. |
| Aprobación | NEW_STUDENT crea Student, GuardianStudent y Enrollment dentro de transacción; ratificación conserva Student/vínculo existentes. | Hay tests; seis escenarios PostgreSQL reales fueron reportados por el usuario, sin informe reproducible completo archivado. |
| Frontend | Login y espacios de APODERADO/ADMINISTRADOR, catálogo, nueva solicitud, historial/detalle/subsanación, documentos, bandeja y expediente. | Los tests con mocks no equivalen a sesión/proveedor real. |
| Gestión documental | Intención, confirmación, metadatos, versiones, listado, descarga con URL firmada y revisión manual. | No está consolidado aquí un reporte completo de carga/descarga real y todos los rechazos de autorización. |
| Prisma/PostgreSQL | Schema y seis migraciones están en el árbol. | El estado de aplicación es por entorno. La base de pruebas `matricula_test_clean` fue reportada antes con seis migraciones aplicadas; no se revalidó aquí. |
| Redis | TTL 300 para tres lecturas permitidas, fallback PostgreSQL e invalidación de catálogo/secciones al crear sección. | No se declara recuperación real outage/restart ni mejora de rendimiento medida. |
| CI | Workflow local `.github/workflows/ci.yml`. | No se encontró evidencia de ejecución satisfactoria en GitHub; no declarar CI verde. |
| Despliegue | Sin evidencia de despliegue productivo. | Ejecución local no es despliegue. |

## Documentos del SDD

- [SDD-F01 — autenticación y acceso](funcionalidades/01-autenticacion-y-acceso.md)
- [SDD-F02 — estudiantes](funcionalidades/02-estudiantes.md)
- [SDD-F03 — vacantes](funcionalidades/03-vacantes.md)
- [SDD-F04 — solicitudes, documentos y subsanación](funcionalidades/04-solicitudes-y-documentos.md)
- [SDD-F05 — revisión y resolución](funcionalidades/05-revision-y-resolucion.md)
- [Interfaces y navegación](interfaces-y-navegacion.md)
- [Modelo de datos](modelo-de-datos.md)
- [Contratos REST](contratos-api.md)
- [Plan de pruebas](../06-pruebas-y-validacion/plan-de-pruebas.md)

## Pruebas y validación

Jest backend, Vitest frontend, E2E HTTP con dobles, spec de integración Redis, validación real PostgreSQL/Supabase reportada y k6 están separados en [`06-pruebas-y-validacion`](../06-pruebas-y-validacion/plan-de-pruebas.md). No se ejecutaron pruebas durante esta actualización. k6 existente cubre `/health` a 5/20/50 VUs; no prueba matrícula ni 2.000 VUs. El workflow no está confirmado como ejecutado en GitHub.

## Pendientes funcionales/técnicos

No se identificaron como completos: notificaciones, constancia de matrícula, CRUD general de estudiantes, gestión de periodos/fechas y administración de conjuntos de requisitos, cursos/docentes/asignaciones, asistencia, calificaciones, portal de estudiante, consultas académicas del apoderado, reportes y configuración general. También falta evidencia reproducible integral de servicios externos, pruebas de usabilidad, carga funcional, CI remoto y despliegue productivo.

## Diferimientos y Sprint 3

RF10, RF26, AC07/EQ-07 y ADR-004 se mantienen **DIFERIDOS** desde 2026-12-01, no eliminados. Sprint 3 permanece con alcance académico oficial pendiente de aprobación; las prioridades técnicas no son aprobación de rúbrica. Ver [`sprint-3/README.md`](../../sprint-3/README.md).
