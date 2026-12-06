# Pruebas automatizadas — Sprint 2

**Estado actualizado:** documentación de la suite localizada en el repositorio; ninguna prueba se ejecutó para esta actualización. No hay aquí un reporte actual de cobertura.

## Backend Jest

Hay pruebas unitarias `*.spec.ts` en `backend/src`, entre otros, para autenticación/guards; casos de uso de solicitudes, consulta, observación, subsanación, aprobación/rechazo; validación y flujo documental; repositorio; y caché Redis. Estas pruebas ejercitan comportamiento con dependencias controladas/mocks cuando así está definido en el spec. Consultar el propio test para conocer qué colaboradores sustituye.

## Frontend Vitest

Hay pruebas `*.test.ts(x)` en `frontend/src` para AuthProvider, servicios de catálogo/solicitudes, formulario NEW_STUDENT, solicitudes propias, documentos, bandeja y expediente administrativo y acciones de revisión. Los componentes que mockean `apiFetch`, AuthProvider o Storage verifican UI/contratos simulados, no disponibilidad del backend ni Supabase real.

## E2E HTTP NestJS

`backend/test/*.e2e-spec.ts` cubre rutas como identidad, lista/detalle, NEW_STUDENT y titularidad/idempotencia. Varias suites reemplazan guards, Prisma o casos de uso por dobles; describirlas como E2E HTTP con dobles, no como integración real PostgreSQL/Auth.

## Redis y PostgreSQL

- `redis-catalog-cache.integration.spec.ts` contempla integración con Redis local condicionada por `RUN_REDIS_INTEGRATION=1`. La existencia del spec no demuestra ejecución.
- Hay código y tests unitarios de las reglas de cache hit/miss, expiración, invalidación y fallback.
- Los seis escenarios PostgreSQL de aprobación (incluido rollback y concurrencia) fueron reportados previamente como ejecución real por el usuario. No se reejecutaron ni se encontró un reporte completo reproducible durante esta actualización.

## Uso de los resultados

No presentar counts de suites, cobertura o éxito basados únicamente en este documento. Al ejecutar, conservar comando, fecha, versiones, destino no sensible, resultado y clasificación de dobles/servicio real. Las pruebas automáticas no reemplazan carga k6, usabilidad, login real ni Storage real.
