# Modelo de datos — Sprint 2

**Estado documental:** descripción del modelo Prisma actual inspeccionado el 2026-12-03. Se documenta el esquema fuente; no se consultó una base de datos en esta actualización y por ello no se afirma que una instancia remota/local coincida en este momento. Tipos y nombres físicos se definen en `backend/prisma/schema.prisma` y las migraciones versionadas.

## Arquitectura de persistencia

PostgreSQL 16 es la fuente de verdad relacional y Prisma ORM 7 es la capa de acceso. El modelo contempla UUID, claves foráneas, índices, restricciones e historial. Supabase Storage privado conserva los objetos binarios aparte de PostgreSQL; la base conserva metadatos, referencias, intenciones y revisiones. Las URLs firmadas se generan temporalmente y no son datos persistentes.

## Identidad, cuentas y vínculos

- `UserAccount` representa la cuenta interna y relaciona su `authSubject` con la identidad autenticada externa. `authSubject` es único.
- `Role` contiene el catálogo de roles, con código único. `UserRole` relaciona cuenta y rol y usa clave compuesta para impedir asignaciones duplicadas.
- `Student` contiene campos opcionales personales y residenciales: `givenNames`, apellidos, tipo/número de documento, nacimiento, sexo, lugar de nacimiento, departamento/provincia/distrito y dirección. No se define unicidad documental en el esquema actual.
- `GuardianStudent` representa el vínculo cuenta-apoderado/estudiante con clave compuesta (`guardianUserId`, `studentId`). La relación compuesta desde solicitudes de estudiante existente conserva la comprobación de vínculo.

## Catálogo académico y vacantes

- `AcademicPeriod` identifica año académico y relaciona grados de oferta, vacantes, conjuntos de requisitos, solicitudes y matrículas.
- `EducationLevel` agrupa `Grade`; `Grade` agrupa `Section`. Sus claves e índices naturales evitan duplicar código/orden/nombre dentro de los ámbitos definidos por el esquema.
- `EnrollmentType` mantiene el catálogo de tipos y estado activo.
- `Vacancy` relaciona periodo, grado y sección; la FK compuesta de sección/grado protege coherencia. Tiene `capacity` y `occupiedCount`, con restricciones SQL de rango en las migraciones. La aprobación vuelve a validar y consume capacidad transaccionalmente; la disponibilidad de lectura no se cachea para decidir.

## Solicitudes, postulante y matrícula

- `EnrollmentRequest` es el expediente compartido por modalidades. `requestKind` y `studentId` son nullable para compatibilidad progresiva/NEW_STUDENT. Siempre conserva actor que presenta, vacante, periodo y conjunto/version de requisitos. La FK compuesta con `GuardianStudent` se mantiene para una solicitud que contiene un estudiante; NEW_STUDENT aún no tiene vínculo estudiante definitivo.
- `EnrollmentRequestApplicant` es uno a uno con solicitud (`requestId` único) y guarda `submittedData` JSONB junto con fechas. El historial de cambios de subsanación se mantiene dentro del JSON bajo gestión del caso de uso; no se añadió tabla de snapshots.
- `Enrollment` se crea al aprobar, referencia solicitud, estudiante, periodo y vacante mediante relaciones/constraints compuestas y limita matrículas duplicadas conforme a las claves únicas definidas por Prisma/migración.
- `RequestReview` conserva eventos administrativos de la solicitud (actor, acción, comentario, fecha). No se reutiliza para decidir un documento individual.

## Requisitos y documentos

- `RequirementSet` pertenece a tipo y periodo, tiene versión y estado; `RequirementSetItem` guarda nombre, descripción, obligatoriedad y orden. Una solicitud fija el conjunto aplicable.
- `RequestDocument` guarda metadatos asociados a la solicitud y conjunto; si `requirementSetItemId` existe, la FK compuesta exige que el ítem pertenezca al conjunto fijado. Puede representar un documento complementario sin ítem, y ese registro no satisface un requisito obligatorio.
- Versiones se relacionan por `versionSeriesId` y `supersedesDocumentId`; la referencia única impide que una versión previa tenga más de una sustitución directa. El modelo conserva documentos previos e historial, no dispone una operación de borrado desde el flujo de usuario.
- `DocumentUploadIntent` liga la autorización temporal de carga a solicitud, conjunto, ítem opcional, usuario solicitante y objeto generado por servidor. Guarda tipo/tamaño declarados, versión, vencimiento y confirmación. Su relación con el documento resultante mantiene trazabilidad.
- `RequestDocumentReview` guarda decisión manual (`APPROVED`/`OBSERVED` conforme al DTO), comentario, revisor y fecha. La mera fila RequestDocument o la existencia física del objeto no equivale a revisión aprobatoria.
- El adaptador usa Supabase Storage privado. El `storageKey` permanece interno; las respuestas públicas deben exponer metadatos autorizados y no la clave. Descargas se entregan mediante URL firmada temporal de 300 segundos.

## Idempotencia

`IdempotencyRecord` conserva usuario, ámbito, clave, huella, estado de procesamiento y posible respuesta. Los endpoints de creación de solicitud reciben `Idempotency-Key`; no se debe suponer que todas las escrituras REST están cubiertas por ese mecanismo.

## Integridad y límites

1. PostgreSQL aplica claves únicas/FK y restricciones de capacidad definidas en migraciones.
2. Las relaciones compuestas de solicitudes/documentos mantienen consistencia de estudiante, periodo, vacante y versión de requisitos.
3. Las solicitudes NEW_STUDENT no generan Student, GuardianStudent ni Enrollment hasta su aprobación.
4. Storage externo y PostgreSQL no comparten transacción distribuida; el flujo usa intención/carga/confirmación y debe poder detectar fallos parciales. La recuperación operativa completa entre proveedores debe tener evidencia de prueba separada.
5. No se inventan reglas de documento institucional, retención o criterios de admisión. La unicidad documental de Student no está impuesta actualmente.

## Evidencia de esquema frente a estado de base

El repositorio tiene migraciones para catálogo académico, postulante y gestión documental. El historial aplicado y el contenido de datos de cualquier base son propiedades del entorno, no se pueden inferir solo de este documento. Para una verificación futura, usar la configuración explícita autorizada y registrar aparte nombre de base, estado de migraciones y fecha; no incluir secretos en evidencias.
