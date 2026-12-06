# Contratos REST — Sprint 2

**Revisión documental:** 2026-12-03. Fuente de verdad para rutas implementadas: controladores NestJS, DTO y casos de uso actuales. No se ejecutó el backend ni se generó Swagger durante esta revisión. Prefijo API: `/api/v1`; cuerpos JSON salvo operaciones de Storage que devuelven una autorización temporal. Swagger se configura en la aplicación.

## Convenciones

- Rutas protegidas aceptan `Authorization: Bearer <access_token>` de Supabase Auth. El backend resuelve cuenta interna y roles; no confía en `user_metadata` ni en IDs de actor enviados en el cuerpo.
- `401` representa token ausente/no válido; `403` rol/cuenta sin autorización; `404` recurso inexistente o, para recursos propios, no perteneciente al usuario; `409` conflicto de negocio/estado/idempotencia. La forma exacta de errores sigue el comportamiento NestJS por operación, no un envelope universal.
- `Idempotency-Key` es obligatorio solo para `POST /enrollment-requests` y `POST /enrollment-requests/new-student`; no asumirlo en otras escrituras. Los handlers conservan el status/cuerpo original en replay y señalan `Idempotency-Replayed` cuando aplica.
- Las solicitudes no reservan vacante. La ocupación se consume durante aprobación.
- Los metadatos documentales, disponibilidad física y decisión administrativa son estados distintos. No se devuelve `storageKey`; una URL firmada de descarga es temporal y no se persiste.
- IA: DIFERIDA (RF10, RF26, AC07/EQ-07, ADR-004).

## Endpoints implementados

| Método | Ruta | Acceso |
|---|---|---|
| GET | `/api/v1/health` | Público |
| GET | `/api/v1/auth/me` | Usuario autenticado; sin rol requerido |
| GET | `/api/v1/enrollment-types` | Público |
| GET | `/api/v1/academic-catalog` | Público |
| GET | `/api/v1/vacancies` | Público |
| GET / POST | `/api/v1/sections` | ADMINISTRADOR |
| POST | `/api/v1/vacancies` | ADMINISTRADOR |
| PATCH | `/api/v1/vacancies/:id/capacity` | ADMINISTRADOR |
| POST | `/api/v1/enrollment-requests` | APODERADO; Idempotency-Key |
| POST | `/api/v1/enrollment-requests/new-student` | APODERADO; Idempotency-Key |
| GET | `/api/v1/enrollment-requests/mine` | APODERADO; solo propias |
| GET | `/api/v1/enrollment-requests/:id/mine` | APODERADO; solo propia |
| POST | `/api/v1/enrollment-requests/:id/resubmit` | APODERADO titular |
| GET | `/api/v1/enrollment-requests` | ADMINISTRADOR |
| GET | `/api/v1/enrollment-requests/:id` | ADMINISTRADOR |
| POST | `/api/v1/enrollment-requests/:id/start-review` | ADMINISTRADOR |
| POST | `/api/v1/enrollment-requests/:id/observe` | ADMINISTRADOR |
| POST | `/api/v1/enrollment-requests/:id/approve` | ADMINISTRADOR |
| POST | `/api/v1/enrollment-requests/:id/reject` | ADMINISTRADOR |
| POST | `/api/v1/enrollment-requests/:id/documents/upload-intents` | APODERADO titular |
| POST | `/api/v1/enrollment-requests/:id/documents/upload-intents/:intentId/confirm` | APODERADO titular |
| GET | `/api/v1/enrollment-requests/:id/documents` | APODERADO titular o ADMINISTRADOR |
| POST | `/api/v1/enrollment-requests/:id/documents/:documentId/download-url` | APODERADO autorizado o ADMINISTRADOR |
| POST | `/api/v1/enrollment-requests/:id/documents/:documentId/reviews` | ADMINISTRADOR |

## Identidad y consultas de catálogo

- `GET /auth/me`: sin cuerpo. `200` devuelve `id` (UUID interno), `authSubject` y `roles`. No admite ID objetivo; usuario externo sin `UserAccount`: `403`; token no válido: `401`.
- `GET /enrollment-types`: `200` arreglo de tipos activos (`id`, `code`, `displayName`).
- `GET /academic-catalog`: `200` catálogo de periodos, niveles, grados y secciones existentes.
- `GET /vacancies`: `200` arreglo con IDs de periodo/nivel/grado/sección, capacidad, ocupación y disponibilidad informativa. La disponibilidad del endpoint no autoriza aprobación.
- `GET /sections` (ADMINISTRADOR): `200` secciones con IDs y datos académicos.
- `POST /sections` (ADMINISTRADOR): DTO `{ gradeId, displayName }`; `201` sección creada, `400` validación, `404` grado ausente, `409` conflicto.
- `POST /vacancies` (ADMINISTRADOR): DTO `{ periodId, gradeId, sectionId, capacity }`; `201`, errores de validación/referencias/conflicto según el handler.
- `PATCH /vacancies/:id/capacity` (ADMINISTRADOR): DTO `{ capacity }`; `200` capacidad y ocupación; `404` no encontrada, `409` si no puede reducirse bajo ocupación.

## Solicitudes del apoderado

### Crear solicitud de estudiante existente

`POST /enrollment-requests`, rol APODERADO. Header `Idempotency-Key` requerido (8–128 caracteres según decorador/documentación del controlador). DTO `{ studentId, vacancyId, enrollmentTypeId }`, UUID v4. El backend verifica vínculo `GuardianStudent`, tipo activo, vacante y conjunto publicado. `201` incluye identificadores de solicitud, estudiante, actor, vacante, periodo y conjunto, estado y fecha. No reserva plaza. Los códigos concretos de validación/error están documentados en Swagger/controller; posibles `400`, `401`, `403`, `404`, `409`.

### Crear postulante nuevo

`POST /enrollment-requests/new-student`, rol APODERADO y `Idempotency-Key`. DTO `{ vacancyId, enrollmentTypeId, applicant }`. `applicant` es requerido como objeto; sus campos interiores opcionales incluyen datos personales/residenciales, `identityDocuments[]` y declaración `disability` según `CreateNewStudentEnrollmentRequestDto`. `201` crea EnrollmentRequest con `requestKind: NEW_STUDENT`, `studentId: null` y `EnrollmentRequestApplicant.submittedData`; no crea Student, GuardianStudent ni Enrollment ni reserva vacante. Maneja validación, autorización, vacante/tipo/conjunto e idempotencia; no se debe inferir obligatoriedad institucional de campos opcionales.

### Listar y consultar solicitudes propias

- `GET /enrollment-requests/mine`: actor derivado del token; `200` resúmenes propios con estado, fechas, modalidad y resumen académico/nombre básico. Sin paginación/filtros de servidor; no devuelve todo submittedData.
- `GET /enrollment-requests/:id/mine`: detalle filtrado por ID y `submittedByUserId`; `200` incluye datos provisionales cuando existan y revisiones visibles al apoderado (OBSERVADA/SUBSANADA, comentario y fecha, sin datos internos innecesarios del actor). Solicitud ajena/inexistente no se revela y devuelve not-found conforme al handler.
- `POST /enrollment-requests/:id/resubmit`: solo solicitud OBSERVADA del titular; para NEW_STUDENT DTO `{ applicant }` requerido con campos permitidos; para ratificación conserva comprobación GuardianStudent y no actualiza Applicant inexistente. Cambia estado a PENDIENTE y registra SUBSANADA/historial; no admite que el cliente envíe changeHistory. No usa Idempotency-Key.

## Administración de solicitudes

- `GET /enrollment-requests`: ADMINISTRADOR; `200` lista completa, sin paginación/filtro de servidor. Incluye datos de identificación limitados y nombre básico, no submittedData completo.
- `GET /enrollment-requests/:id`: ADMINISTRADOR; `200` expediente con solicitud, Student o datos provisionales, vacante/periodo, conjunto e ítems ordenados, metadatos documentales y RequestReview/RequestDocumentReview según respuesta actual. `hasDocumentRecord` acredita solo una asociación registrada, no la presencia del objeto ni aprobación documental.
- `POST /enrollment-requests/:id/start-review`: sin cuerpo; transición `PENDIENTE → EN_REVISION`; `201` transición y revisión; `409` estado incompatible/concurrencia.
- `POST /enrollment-requests/:id/observe`: DTO `{ comment }`, longitud validada por DTO; transición `EN_REVISION → OBSERVADA`; `201` transición/revisión. Comentario general, no asignado a campos.
- `POST /enrollment-requests/:id/approve`: cuerpo opcional para ratificación/legacy; DTO expone `documentType?`, `documentNumber?`. Para NEW_STUDENT el caso de uso exige ambos y exige que correspondan a identidad declarada. Solo EN_REVISION; verifica requisitos obligatorios, duplicidad e inventario de vacante, crea Student/GuardianStudent/Enrollment y registra resolución en una transacción. `201` resultado; conflictos/validaciones pueden ser `400` o `409` según causa. No usa Idempotency-Key.
- `POST /enrollment-requests/:id/reject`: DTO `{ comment }` con longitud validada; solo EN_REVISION, transición `→ RECHAZADA`; `201` transición y revisión. No usa Idempotency-Key.

## Gestión documental

- `POST /enrollment-requests/:id/documents/upload-intents` (APODERADO titular): DTO `fileExtension`, `contentType`, `sizeBytes` (1–10 MiB), opcional `requirementSetItemId`, `category` informativa para complementario y `replacesDocumentId`. El servidor genera ruta/versionado. La respuesta de intención autoriza la carga temporal; no exponer `storageKey`.
- `POST /enrollment-requests/:id/documents/upload-intents/:intentId/confirm` (APODERADO titular): confirma tras comprobar físicamente objeto, tamaño/MIME y condiciones de intención; registra metadatos. `201` en éxito.
- `GET /enrollment-requests/:id/documents`: metadatos sin `storageKey` ni URL firmada permanente; acceso titular/administrador. `200` arreglo/listado según el use case.
- `POST /enrollment-requests/:id/documents/:documentId/download-url`: acceso autorizado; `201` autorización con URL de descarga firmada temporal (300 segundos). El token firmado no se guarda permanentemente.
- `POST /enrollment-requests/:id/documents/:documentId/reviews`: ADMINISTRADOR; DTO `{ decision: APPROVED | OBSERVED, comment? }`; `201` registra decisión manual/historial. No hay verificación automática por IA.

La revisión documental, el archivo físico y los metadatos son dimensiones separadas. Documentos complementarios no satisfacen ítems obligatorios. Las URLs firmadas son credenciales temporales: no deben escribirse en logs ni persistirse.

## Contratos propuestos o pendientes

No se consideran implementados por los controladores actuales: CRUD general de estudiantes/perfiles, gestión de periodos/calendario, administración de conjuntos de requisitos, notificaciones, constancias, asistencia, cursos, calificaciones, reportes y asistente IA. Ejemplos antiguos que mencionan `/users/me`, `/students`, `/observations`, `/decision`, `/resubmissions`, descarga binaria directa o paginación no describen rutas vigentes y no deben utilizarse como contrato de cliente. La IA está DIFERIDA.
