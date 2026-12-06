# Sprint 3 — planificación y estado

## Alcance académico oficial

**PENDIENTE DE APROBACIÓN.** La rúbrica, criterios formales de aceptación y
entregables oficiales de Sprint 3 no están definidos/aprobados en los
documentos revisados. Las prioridades siguientes son orientación técnica de
cierre comunicada por el equipo; no son un alcance académico aprobado.

## Estado de la solución que puede apoyar una demostración

El repositorio dispone de flujos implementados para autenticación/autorización,
catálogo y vacantes, nueva solicitud, historial y subsanación del apoderado,
bandeja y expediente administrativo, revisión/observación/aprobación/rechazo,
gestión documental privada y caché Redis selectiva. El alcance residual y la
calidad de evidencia se detallan en la [matriz maestra de trazabilidad](../MATRIZ_TRAZABILIDAD.md).
Este estado se basa en inspección documental del código y pruebas existentes,
no en ejecución nueva; las validaciones manuales reportadas no equivalen a un
informe reproducible.

## Propuesta técnica no aprobada

**NO APROBADA COMO ALCANCE ACADÉMICO.** Si el curso solicita una propuesta de
cierre, se sugiere revisar con el docente/institución, en este orden:

1. Congelar y demostrar el flujo actual con datos ficticios y roles separados.
2. Consolidar evidencia reproducible de integración PostgreSQL, Auth y Storage;
   no repetir escritura real sin revisar destino y seguridad.
3. Ejecutar el workflow CI en GitHub y registrar el resultado.
4. Completar documentación reproducible de instalación/ejecución y seguridad.
5. Acordar el destino compatible con Cloudflare, desplegar en entorno de prueba
   y validar dominios, HTTPS, variables y observabilidad.
6. Preparar una prueba k6 funcional y prueba de usabilidad con protocolo
   aprobado; no afirmar 2.000 VUs antes de ejecutarla.

Esta lista no modifica ni sustituye la rúbrica de Sprint 3.

## Diferimientos conservados

La IA queda **DIFERIDA** para etapa posterior: RF10, RF26, AC07/EQ-07 y
ADR-004. Se mantienen los requisitos originales y sus referencias en la matriz;
no se eliminan del backlog ni son bloqueantes para la demostración del flujo
tradicional de matrícula. Los documentos originales de Sprint 1 permanecen
como línea base histórica.
