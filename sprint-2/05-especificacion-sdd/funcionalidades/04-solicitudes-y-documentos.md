# SDD-F04 — Solicitudes, documentos y subsanación

**Trazabilidad:** RF03, RF04, RF05, RF07; HU03–HU05. **Clasificación:** Sprint 2. **Estado actualizado (2026-12-03): IMPLEMENTADO CON PRUEBAS AUTOMATIZADAS; la validación externa integral necesita evidencia consolidada.** Las rutas implementadas se describen en [`contratos-api.md`](../contratos-api.md); los criterios institucionales no confirmados siguen fuera de este diseño.

## Diseño funcional conservado

El trámite conserva un expediente `EnrollmentRequest`, selección de modalidad, vacante/periodo y conjunto/version de requisitos. Una solicitud de estudiante existente verifica el vínculo GuardianStudent. La modalidad NEW_STUDENT guarda temporalmente información en `EnrollmentRequestApplicant.submittedData`; no crea Student definitivo ni Enrollment antes de aprobar. Durante subsanación el backend actualiza los datos vigentes y genera changeHistory; no acepta historial suministrado por cliente. Las observaciones se guardan en RequestReview como comentarios administrativos generales.

## Implementación actual

- El apoderado registra solicitud tradicional o NEW_STUDENT; Idempotency-Key se exige solo en estos dos endpoints.
- El apoderado lista y consulta exclusivamente sus solicitudes. El administrador usa endpoints y vistas administrativos separados.
- El ciclo contempla PENDIENTE, EN_REVISION, OBSERVADA, subsanación a PENDIENTE, APROBADA y RECHAZADA conforme a casos de uso actuales. La aprobación se limita al backend y valida estado.
- Documentos: `DocumentUploadIntent` genera una autorización temporal; el cliente carga al Storage privado y confirma mediante backend; el adaptador verifica objeto y registra metadatos/versiones. Hay listado, URL firmada de descarga de cinco minutos y decisión manual de documento.
- Supabase Storage conserva binarios; PostgreSQL guarda claves internas, metadatos, versiones, intents y revisiones. No exponer storageKey, URLs permanentes ni claves privilegiadas.
- Versiones anteriores se conservan; el diseño no habilita eliminación desde UI. Documentos históricos pueden tener disponibilidad UNKNOWN, que no equivale a archivo disponible ni aprobado.
- Los documentos complementarios no sustituyen ítems obligatorios. `hasDocumentRecord` indica asociación de metadatos, no disponibilidad física ni verificación.

## Validaciones e invariantes

1. El backend deriva actor/rol del token y filtra por titularidad en endpoints propios.
2. El identificador del requisito se valida contra el conjunto fijado en la solicitud; un adjunto general no satisface requisito obligatorio.
3. La intención comprueba extensión/MIME/tamaño (máximo 10 MiB); la confirmación valida objeto físico y metadatos esperados. Se usan rutas versionadas únicas y sin sobrescritura.
4. Las URLs de descarga son firmadas, autorizadas y temporales (300 s); no deben persistirse ni filtrarse a logs.
5. El reemplazo crea una versión nueva y conserva anterior y su historial de revisión.
6. La aprobación comprueba requisitos obligatorios y disponibilidad en transacción, no por dato cacheado.
7. PostgreSQL y Storage no comparten transacción. Errores parciales requieren detección/conciliación; no se afirma una recuperación distribuida automática completa sin evidencia específica.

## Pruebas y límites

Hay pruebas Jest de casos de uso/adaptador y Vitest de componentes/servicios. Algunas E2E usan dobles; no demuestran Storage/Auth reales. El usuario reportó pruebas PostgreSQL reales de aprobación, incluidos rollback y concurrencia, pero no hay informe reproducible consolidado. Las pruebas reales integrales de Storage y aislamiento requieren evidencia separada. No se ejecutaron pruebas en esta actualización documental.

## Pendiente

Notificaciones RF06 y constancia RF08; carga de usabilidad; informe durable de integración real; gestión administrativa general de conjuntos/versiones si se confirma como alcance. No se inventan campos personales, documentos obligatorios ni reglas de admisión. RF10/HU07 asistencia IA permanece DIFERIDA.
