# Software Design Document (SDD)

Este documento es el índice general de la documentación técnica. El contenido de Sprint 1 conserva el diseño y análisis originales; Sprint 2 define el alcance funcional y los contratos propuestos para un MVP. Las propuestas no implican que exista una aplicación implementada.

## Estructura

- [README del proyecto](README.md)
- [Auditoría inicial del repositorio](AUDITORIA_PROYECTO.md) — fotografía anterior a la reorganización.

### Sprint 1 — análisis y diseño

- [Análisis de sistema](sprint-1/01-analisis-de-sistema/)
- [Arquitectura](sprint-1/02-arquitectura/)
- [Diseño de software](sprint-1/03-diseno-de-software/)
- [Modelo C4](sprint-1/04-modelo-c4/)

### Sprint 2 — MVP de matrícula

- [Especificación SDD](sprint-2/05-especificacion-sdd/README.md)
- [Especificaciones funcionales](sprint-2/05-especificacion-sdd/funcionalidades/)
- [Modelo de datos](sprint-2/05-especificacion-sdd/modelo-de-datos.md)
- [Contratos REST y preparación OpenAPI](sprint-2/05-especificacion-sdd/contratos-api.md)
- [Interfaces y navegación](sprint-2/05-especificacion-sdd/interfaces-y-navegacion.md)
- [Plan de pruebas y validación](sprint-2/06-pruebas-y-validacion/plan-de-pruebas.md)
- [Pruebas unitarias e integración](sprint-2/06-pruebas-y-validacion/pruebas-unitarias.md)
- [Pruebas API](sprint-2/06-pruebas-y-validacion/pruebas-api.md)
- [Pruebas de carga](sprint-2/06-pruebas-y-validacion/pruebas-de-carga.md)
- [Análisis de base de datos y caché](sprint-2/06-pruebas-y-validacion/analisis-base-datos-cache.md)
- [Informe de validación](sprint-2/06-pruebas-y-validacion/informe-validacion.md)
- [Evidencias](sprint-2/evidencias/)

### Trazabilidad y alcance vigente

- [Matriz maestra de trazabilidad de los tres sprints](MATRIZ_TRAZABILIDAD.md)
- **Decisión de alcance (2026-12-01):** RF10, RF26, AC07/EQ-07 y ADR-004 están DIFERIDOS a una etapa posterior. Se mantienen en el backlog y no bloquean el flujo tradicional de matrícula. Los documentos originales de Sprint 1 se conservan como línea base histórica.

### Sprint 3

- [Planificación vigente y alcance pendiente de aprobación](sprint-3/README.md)

El código de producto, cuando se autorice su implementación, residirá en [frontend](frontend/) y [backend](backend/), fuera de las carpetas de sprint.

## Estado

La documentación de Sprint 2 incluye especificaciones y evidencia de implementación/validación de distinto alcance. Consulta la matriz maestra para distinguir lo documentado, implementado y verificado. Las propuestas no equivalen por sí solas a evidencia de cumplimiento.
