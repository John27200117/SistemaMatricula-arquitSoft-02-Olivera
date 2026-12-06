# SDD-F03 — Consulta y gestión de vacantes

**Trazabilidad:** RF02, RF13, RF14; HU02, HU08, HU09. **Clasificación:** SPRINT_2. **Estado actualizado (2026-12-03): IMPLEMENTADO PARCIALMENTE.** Consultas y operaciones de secciones/vacantes están implementadas; periodos/calendario no identificados.

## Objetivo y alcance

Permitir consultar vacantes con nombres de nivel, grado, sección y año académico. Las capacidades y registros de vacantes se crean solo cuando estén definidos por la institución.

## Actores y precondiciones

- Apoderado autenticado consulta vacantes publicadas.
- Personal administrativo autorizado gestiona vacantes.
- Una vacante corresponde a una sección de un grado y periodo académico; la FK compuesta conserva la correspondencia entre sección y grado.

## Flujo principal

## Implementación contrastada (2026-12-03)

`GET /api/v1/academic-catalog`, `GET /api/v1/enrollment-types` y
`GET /api/v1/vacancies` ofrecen consultas de lectura; el apoderado consume
catálogo/tipos/vacantes. Para ADMINISTRADOR existen `GET /sections`,
`POST /sections`, `POST /vacancies` y `PATCH /vacancies/:id/capacity`.
NestJS y Prisma implementan las operaciones en backend. La disponibilidad
usada para aprobar se valida en el flujo transaccional, no en la caché.
No existe administración identificada de periodos académicos ni calendario
de fechas; RF14 permanece parcial. Las pruebas de código no son una prueba
de carga ni de operación productiva.

1. El cliente consulta el catálogo académico y/o las vacantes mediante los endpoints documentados.
2. El backend devuelve identificadores y nombres legibles de nivel, grado y sección, además del año académico, capacidad y disponibilidad calculada.
3. El administrador actualiza la capacidad/disponibilidad mediante operación autorizada.
4. El sistema valida la operación y persiste el cambio.
5. Redis cachea tipos, catálogo y secciones durante 300 s; vacantes no se cachean y la aprobación no utiliza datos cacheados.

## Flujos alternativos

- Grado/sección inexistente o no disponible: resultado vacío o error de validación según contrato acordado.
- Actualización por usuario sin permiso: denegación sin mutación.
- Error de caché: consulta a base de datos; un error de caché no cambia el valor autoritativo.
- Conflicto de concurrencia entre cambio de capacidad y aprobación: la aprobación vuelve a verificar la base de datos en transacción.

## Reglas de negocio

- La base de datos es fuente de verdad para disponibilidad.
- No se aprueba matrícula basándose en una cifra de caché.
- Un cambio de capacidad no puede dejar la matrícula confirmada por encima del valor permitido; tratamiento de reducciones por confirmar.
- Fechas, criterios y políticas de exposición de disponibilidad están pendientes.

## Criterios de aceptación

- Apoderado autorizado consulta disponibilidad por filtros válidos.
- Solo rol autorizado modifica datos de vacantes.
- Tras cambios, las consultas reflejan el valor actualizado dentro del TTL/invalidez configurados.
- La aprobación concurrente de última vacante no excede la capacidad ni duplica matrícula.

## Tareas técnicas

- El catálogo confirmado define 3 niveles y 14 grados; los nombres y registros de secciones continúan pendientes de confirmación.
- Diseñar restricciones de integridad e índices de búsqueda.
- Redis para las lecturas permitidas y la invalidación tras crear sección están implementados y tienen pruebas automatizadas; rendimiento real no medido.
- Aprobación transaccional implementada; escenarios de concurrencia PostgreSQL reportados manualmente, con informe reproducible pendiente.

Ver [modelo de datos](../modelo-de-datos.md), [estrategia DB/caché](../../06-pruebas-y-validacion/analisis-base-datos-cache.md) y [pruebas de carga](../../06-pruebas-y-validacion/pruebas-de-carga.md).
