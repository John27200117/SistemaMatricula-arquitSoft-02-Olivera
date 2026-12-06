# Integridad de modalidades y asignación de matrícula 2027

## Correspondencia de modalidades

Los códigos técnicos se fijan en PostgreSQL: `NEW_STUDENT` requiere un conjunto publicado cuyo tipo sea `MATRICULA_NUEVA`; `RATIFICATION`, `RATIFICACION`; y `TRANSFER`, `TRASLADO`. El trigger de solicitud comprueba la pareja en cada INSERT/UPDATE. El código de un tipo queda inmutable cuando tiene un conjunto publicado o una solicitud, y la identidad (tipo y periodo) de un conjunto queda inmutable después de publicarse o usarse. Los guardas preexistentes protegen los ítems del conjunto publicado. Los endpoints NestJS repiten la comprobación para entregar errores controlados; la base conserva la garantía definitiva.

Las modalidades permanecen inactivas hasta que se publiquen sus conjuntos revisados. Esta migración no activa tipos ni inserta requisitos.

## Preferencia y asignación

`ENROLLMENT_REQUEST.vacancy_id` y `grade_id` conservan la preferencia seleccionada por la familia. `ENROLLMENT.vacancy_id` y `grade_id` registran la asignación definitiva al aprobar. Las claves foráneas compuestas de ambas tablas fuerzan coincidencia de periodo y grado con la vacante relacionada; `enrollment_request_id_student_period_grade_uq` preserva además la relación matrícula-solicitud-estudiante del mismo periodo y grado. Para solicitudes explícitas de 2027, el administrador envía `assignedVacancyId`; si no lo hace, la aprobación responde 400. Las filas históricas con `request_kind IS NULL` pueden seguir usando la preferencia como destino para mantener compatibilidad.

La vacante definitiva puede pertenecer a otra sección, pero no a otro grado o periodo. Solo se incrementa el contador de la vacante asignada y la actualización es condicional al contador observado. No se reserva cupo al crear o presentar una solicitud.

## Evaluaciones administrativas

`ENROLLMENT_REQUEST_ASSESSMENT` es append-only: triggers rechazan UPDATE, DELETE y TRUNCATE. Cada fila registra criterio, resultado, resumen de evidencia revisada, responsable interno y fecha generada por la base. El endpoint exige `ADMINISTRADOR`, y la base también verifica el rol interno del revisor. El campo `evidence_reviewed` es un resumen manual: no almacenar datos personales innecesarios, rutas internas, credenciales ni URLs firmadas.

La evaluación `PRIORITY / DISABILITY / CONFIRMED` solo se acepta cuando referencia un ítem `DISABILITY_EVIDENCE` y un documento actual, confirmado, disponible y con última revisión `APPROVED`. El snapshot `ENROLLMENT.disability_priority_eligible` se deriva de la evaluación más reciente: `TRUE` para `CONFIRMED`, `FALSE` para `NOT_CONFIRMED`, y `NULL` si no hay clasificación o el resultado es `UNVERIFIED`. Las matrículas históricas se mantienen `NULL`; nunca se cuentan como clasificación negativa. Triggers impiden asignar `TRUE` sin evaluación administrativa válida y limitan a dos matrículas confirmadas por sección/aula y periodo. El bloqueo asesorado se realiza en PostgreSQL antes de contar, por lo que las aprobaciones concurrentes quedan serializadas.

## Documentación extranjera: verificación separada

No se infiere nacionalidad únicamente del tipo de documento y no se codifica un documento extranjero institucionalmente obligatorio. Cuando el conjunto publicado configure un ítem opcional `FOREIGN_DOCUMENTS` con `applicabilityMode=ADMIN_REVIEW` y `verificationMode=DOCUMENT_SET_COMPLETE`, la administración registra si aplica. Si aplica, se deben añadir dos evaluaciones independientes `REQUIREMENT_COMPLETENESS`: `FOREIGN_IDENTITY` y `FOREIGN_AGE`, ambas `COMPLETE`, con su documento de evidencia específico. Cada referencia debe pertenecer a la solicitud y al ítem, ser la versión vigente, estar confirmada y disponible, y tener la última revisión `APPROVED`. Se pueden usar dos documentos diferentes; si un documento acredita ambos aspectos, cada evaluación debe confirmarlo expresamente por separado. La aplicación no inventa documentos probatorios ni acepta una única revisión como prueba automática de identidad y edad.

## Requisitos condicionales y alternativas

Los requisitos condicionales se representan como ítems no obligatorios con `applicabilityMode=ADMIN_REVIEW`. Debe existir una evaluación `APPLIES` o `NOT_APPLICABLE`; `UNVERIFIED` o ausencia impide aprobar. Los ítems `DISABILITY_EVIDENCE` representan un requisito configurado para alternativas aprobadas: la configuración institucional debe agrupar las alternativas en un único ítem, de modo que cualquier documento actual aprobado que cumpla esa evidencia satisface el ítem. No se publican conjuntos vacíos ni se crea contenido de seed como requisito institucional.

## Regla de edad de primer grado

Para solicitudes del periodo académico 2027 destinadas al primer grado de `PRIMARIA` (`GRADE.sort_order=1`), la fecha de nacimiento declarada debe acreditar seis años cumplidos al 31/03/2027, es decir, una fecha no posterior al 31/03/2021. La fecha se valida durante la aprobación; el requisito de evidencia extranjera, si se configuró, verifica identidad y edad documentalmente por evaluaciones independientes.

## Migración, rollback y replay

La migración `20261204150000_add_2027_modality_assessment_allocation` usa una transacción explícita. Antes de aplicar, se recomienda respaldo recuperable, `migrate status`, comprobación del destino y revisión del preflight que valida datos que no admiten inferencia. Un error antes de COMMIT revierte toda la migración.

No se recomienda un rollback descendente después de haber recibido solicitudes o evaluaciones: eliminar columnas/tablas perdería evaluaciones y clasificación. Antes de la primera aplicación, la recuperación es restaurar el respaldo validado si la operación se autorizó y el despliegue se detuvo; después de datos operativos, corregir mediante una migración forward. Para pruebas, usar una base PostgreSQL aislada y desechable, reproducir todas las migraciones en orden, ejecutar `migrate status`, y verificar catálogo/constraints; para probar fallos, usar copias temporales de SQL, nunca los archivos originales ni una base compartida.
