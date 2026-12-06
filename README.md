# Sistema de Matrícula y Gestión Académica

## Integrante
John Anthony Olivera Espinoza

## Descripción
Proyecto académico de una aplicación web para gestionar la matrícula
escolar y la información académica en los niveles de Inicial, Primaria y Secundaria.

El sistema contempla solicitudes de matrícula, presentación y revisión
de documentos, gestión de estudiantes, cursos y docentes, registro de
asistencia y calificaciones, y generación de reportes.

La línea base de Sprint 1 contempla inteligencia artificial para apoyar la
revisión documental y la atención de consultas. Por decisión de alcance del
2026-12-01, RF10 y RF26 quedan DIFERIDOS a una etapa posterior; se conservan
en el backlog y no bloquean la integración actual del sistema de matrícula.

## Caso de estudio
I.E.P. Javier Pérez de Cuéllar.

La institución se utiliza como referencia para la propuesta académica.
Los procesos descritos son supuestos de diseño pendientes de validación.

## Arquitectura actual
Aplicación web React, Vite y TypeScript conectada por API REST a un backend
NestJS/TypeScript organizado como monolito modular y con capas de Clean
Architecture. PostgreSQL 16 se gestiona mediante Prisma ORM 7. Supabase Auth
provee autenticación; Supabase Storage se usa como almacenamiento privado de
objetos documentales; Redis actúa como caché best-effort para lecturas
seleccionadas. PostgreSQL sigue siendo la fuente de verdad.

## Documentación y sprints
La documentación de Sprint 1 y la especificación del MVP de Sprint 2 están indexadas en [SDD.md](SDD.md). La matriz maestra y el estado de trazabilidad están en [MATRIZ_TRAZABILIDAD.md](MATRIZ_TRAZABILIDAD.md). La línea base de Sprint 1 permanece en `sprint-1/`; Sprint 2 está en `sprint-2/`.

El repositorio contiene flujos de apoderado y administración para solicitudes
de matrícula nueva, consulta, subsanación, revisión, aprobación/rechazo y
gestión documental. La matriz maestra distingue código y pruebas automatizadas
de validaciones manuales reportadas, integraciones externas reproducibles y
trabajo pendiente. No se declara despliegue productivo ni ejecución satisfactoria
de CI en GitHub.

El Sprint 3 aún no tiene alcance académico oficial aprobado. La IA permanece
DIFERIDA (RF10, RF26, AC07/EQ-07 y ADR-004); estos elementos siguen en el backlog.

## Curso
IS-488 Arquitectura de Software

## Universidad
Universidad Nacional de San Cristóbal de Huamanga

## Semestre
2026-II
