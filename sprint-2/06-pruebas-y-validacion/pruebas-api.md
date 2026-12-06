# Pruebas de API — Sprint 2

**Estado documental:** los contratos implementados están descritos en [`contratos-api.md`](../05-especificacion-sdd/contratos-api.md) y contrastados con controller/DTO/casos de uso a 2026-12-03. No se ejecutó Postman ni Swagger en esta actualización.

## Evidencia disponible

- Colección Postman v2.1 y evidencia en `sprint-2/evidencias/01-postman/` (exportada desde OpenAPI; exportar no demuestra ejecución de todas las solicitudes).
- Swagger/OpenAPI configurado por NestJS.
- Pruebas E2E HTTP Jest en `backend/test/`; leer cada spec para ver si usa dependencias reales o dobles.
- Pruebas unitarias Jest de casos de uso y pruebas Vitest de servicios/UI frontend.

## Áreas cubiertas en el contrato actual

Identidad, catálogos, tipos, vacantes, secciones, creación de solicitud tradicional y NEW_STUDENT, consultas propias, subsanación, bandeja/expediente administrativo, inicio de revisión, observación, aprobación/rechazo y gestión documental (intención, confirmación, lista, URL de descarga y revisión manual). Los endpoints propuestos que no tienen controller actual están marcados como pendientes en el contrato y no deben incluirse como capacidades disponibles.

## Límites

- E2E con mocks valida el manejo HTTP de los colaboradores simulados, no persistencia, Supabase Auth ni objetos Storage.
- Las seis pruebas reales PostgreSQL de aprobación se reportaron manualmente, pero su informe reproducible no se encontró archivado.
- No hay evidencia de una colección Postman ejecutada completa contra la API para todos los endpoints.
- No se afirma conformidad automática entre el JSON generado de Swagger y todos los ejemplos; la respuesta contractual debe mantenerse alineada con controller/DTO.

## Próxima evidencia a registrar

Registrar para cada llamada: método/ruta, rol ficticio, status, aserción, configuración de prueba sanitizada y si servicios externos fueron reales o simulados. No incluir tokens, claves, URLs firmadas ni identificadores personales. Toda escritura debe usar base/servicios aislados autorizados.
