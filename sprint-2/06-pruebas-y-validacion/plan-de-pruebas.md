# Plan de pruebas y validación — Sprint 2

**Revisión documental:** 2026-12-03. Este plan separa pruebas implementadas, resultados históricos reportados y validaciones pendientes. No se ejecutaron pruebas durante esta actualización.

## Alcance

Validar autenticación/autorización, catálogo y vacantes, creación/consulta/subsanación, gestión documental, revisión administrativa, aprobación/rechazo, caché, persistencia y comunicación frontend/backend. La IA (RF10/RF26, AC07/EQ-07, ADR-004) permanece DIFERIDA.

## Tipos de prueba y evidencia

| Tipo | Herramienta/ubicación | Qué aporta | Límite de interpretación |
|---|---|---|---|
| Unitarias de backend | Jest, `backend/src/**/*.spec.ts` | Casos de uso, adaptadores, guards, repositorios, reglas y fallback según dobles configurados. | No prueba por sí sola PostgreSQL, Redis ni servicios Supabase reales. |
| Componentes/servicios frontend | Vitest, `frontend/src/**/*.test.*` | Formularios, estado, servicios API, auth simulada y renderizado/error. | Los stubs de API/Auth no equivalen a sesión de navegador con proveedor real. |
| E2E HTTP NestJS | `backend/test/*.e2e-spec.ts` | Rutas, pipes/guards y respuestas HTTP en escenarios configurados. | Varias suites sustituyen Prisma/guards/servicios por dobles; revisar cada spec antes de llamarla integración real. |
| Integración PostgreSQL real | Entorno aislado `matricula_test_clean`, si está expresamente habilitado | Restricciones, transacciones, rollback y concurrencia contra PostgreSQL. | Los seis escenarios de aprobación fueron reportados como satisfactorios; su informe repetible no está archivado. No se reejecutaron aquí. |
| Integración Redis real | `redis-catalog-cache.integration.spec.ts`, habilitación `RUN_REDIS_INTEGRATION=1` | Cliente/cache contra Redis local real cuando el servicio está disponible. | La presencia del spec no prueba que se haya ejecutado ni que se completara outage/recovery. |
| Integración Supabase Auth/Storage real | Cuenta/proyecto/bucket exclusivamente de prueba | Login/identity, carga, confirmación, URL firmada, contenido y autorización. | Hay actividad y resultados parciales reportados, pero no se encontró un informe único que pruebe todo el recorrido y todas las negativas. |
| Manual de navegador | UI React/Vite con cuentas ficticias | Experiencia y navegación de los dos roles. | Requiere fecha, entorno y resultado sanitizado; no se repitió en esta revisión. |
| Carga | k6 | Medición según perfil y entorno registrados. | Evidencia existente solo para `/health`, 5/20/50 VUs por 30 s. No mide matrícula ni 2.000 VUs. |

## Cobertura funcional automatizada

Los tests del árbol cubren áreas de `auth`, casos de uso de `enrollment`, adaptador de Storage/Redis y componentes frontend. Los archivos `*.spec.ts`, `*.e2e-spec.ts` y `*.test.tsx` son evidencia de test codificado, no un reporte de ejecución vigente ni de cobertura integral. No se establece umbral porcentual como aprobado en este plan.

Casos críticos que deben conservarse: autorización por rol/titularidad; NEW_STUDENT sin Student antes de aprobar; subsanación e historial; requisito obligatorio; identidad duplicada; rollback; consumo concurrente de última vacante; documentos complementarios separados de requisitos; autorización de URLs de descarga; versiones sin sobrescritura; cache fallback e invalidación.

## Validaciones manuales previamente reportadas

El usuario informó una ejecución real de seis escenarios PostgreSQL para aprobación NEW_STUDENT: éxito, documento/identidad duplicada, requisitos incompletos, rollback, concurrencia de vacantes y concurrencia de identidad. Se registra como **validación manual reportada**, no como test repetido ni artefacto reproducible. La integración real completa de Storage y la recuperación real Redis deben reportarse por separado cuando exista evidencia verificable.

## Condiciones para futuras ejecuciones

- Usar configuración aislada explícita y comprobar destino antes de toda prueba que escriba.
- No apuntar a desarrollo compartido ni producción; no copiar `.env` al repositorio.
- Utilizar datos ficticios con marcadores de ejecución y limpiar únicamente los datos creados si el caso lo permite.
- No ejecutar migraciones, seeds o pruebas destructivas desde el conjunto de validaciones ordinarias sin autorización específica.
- Informar cada prueba como ejecutada/no ejecutada, método, destino sanitizado, resultado y limitación.

## Criterios pendientes

- Prueba k6 representativa y objetivo de hasta 2.000 VUs, con perfil, recursos, latencia y error acordados.
- Prueba de usabilidad con cinco personas y criterio original de AC08.
- Informe durable/reproducible de PostgreSQL, Redis y Supabase real.
- Medición de cobertura y umbral aprobado.
- Evidencia de workflow ejecutado satisfactoriamente en GitHub; el workflow local no basta.
