# Análisis de base de datos y caché — Sprint 2

**Actualizado:** 2026-12-03. Este documento describe la arquitectura de código y las validaciones reportadas; no se consultó una base de datos en esta actualización.

## PostgreSQL y Prisma

- PostgreSQL 16 es el almacenamiento relacional y fuente de verdad; Prisma ORM 7 define el schema y migraciones.
- Las migraciones en el árbol establecen esquema, catálogo académico, postulante provisional y gestión documental. El estado de aplicación depende del entorno. La base aislada `matricula_test_clean` fue reportada anteriormente con seis migraciones aplicadas; no se revalidó aquí.
- NestJS usa `PrismaService` para persistencia. Las relaciones y restricciones se resumen en [`modelo-de-datos.md`](../05-especificacion-sdd/modelo-de-datos.md).
- Aprobación usa transacción para resolver la solicitud, verificar requisitos/capacidad, registrar estudiante/vínculo/matrícula y revisión. Se reportaron pruebas reales de aprobación, duplicidad, requisitos incompletos, rollback y concurrencias; hace falta archivar evidencia reproducible.
- PostgreSQL y Supabase Storage no comparten una transacción distribuida; el flujo documental emplea intención y confirmación y puede requerir reconciliación de fallos parciales.

## Evolución de ADR-003: Redis

La decisión original de caché se conserva; la evolución aprobada usa Redis compartido con node-redis como adaptador de infraestructura de la abstracción de caché de aplicación.

| Consulta | Caché | TTL |
|---|---|---:|
| Tipos de matrícula activos | Redis best-effort | 300 segundos |
| Catálogo académico | Redis best-effort | 300 segundos |
| Listado de secciones | Redis best-effort | 300 segundos |

La conexión local de desarrollo/prueba documentada usa `127.0.0.1:6379`; la URL de Redis se configura por `REDIS_URL`. No se debe copiar credenciales reales a documentación.

### Fallback e invalidación

- Cache miss: consulta PostgreSQL y se intenta llenar la caché.
- Redis ausente, no disponible o error de lectura/escritura: el flujo de lectura continúa con PostgreSQL; fallos de caché best-effort no deben sustituir errores de negocio.
- Al crear sección se invalidan claves de secciones y catálogo académico.
- TTL limita la antigüedad, pero no garantiza consistencia inmediata ni mejora medible.

### Exclusiones

No se cachean vacantes ni disponibilidad, lecturas transaccionales de requisitos, solicitudes, expedientes, documentos privados, autenticación/autorización ni aprobación/decisiones administrativas. El TTL de 60 segundos para requisitos sigue pendiente hasta que exista una consulta independiente de presentación segura.

## Validación y rendimiento

Hay pruebas unitarias del adaptador y de límites/fallback, y un spec de integración Redis condicionado por `RUN_REDIS_INTEGRATION=1`. No se declara que la prueba real de detener/reiniciar Redis haya concluido satisfactoriamente ni que exista evidencia de recuperación reproducible. Las pruebas k6 disponibles solo miden `/health` con 5/20/50 VUs; no demuestran rendimiento de Redis, consultas académicas ni capacidad de matrícula. El efecto de caché deberá medirse con entorno, datos, hit ratio, latencia y carga representativos antes de atribuirle una mejora.

## Decisiones pendientes

- Confirmar topología Redis para despliegue y límites de conexiones.
- Instrumentar métricas operativas/hits, expiraciones y errores.
- Definir invalidaciones ante cualquier operación futura que altere catálogo/secciones.
- Ejecutar y archivar pruebas reales de desconexión/reconexión y comparación de resultados con PostgreSQL.
