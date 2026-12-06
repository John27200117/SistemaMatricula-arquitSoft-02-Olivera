# Interfaces y navegación — Sprint 2

**Estado actualizado:** las principales vistas de APODERADO y ADMINISTRADOR están implementadas en React; esta página refleja los componentes identificados en el repositorio, no un informe de ejecución manual. Autorización real sigue en backend; ocultar o manipular una ruta de frontend no reemplaza guards.

## Flujo de navegación implementado

```mermaid
flowchart TD
  LOGIN[Inicio de sesión Supabase] --> ID[/GET auth/me/]
  ID --> ROLE{Rol interno}
  ROLE -->|APODERADO| A[Espacio del apoderado]
  A --> CAT[Catálogo y vacantes]
  A --> NEW[Crear solicitud NEW_STUDENT]
  A --> MINE[Mis solicitudes]
  MINE --> OWN[Detalle propio]
  OWN --> RESUBMIT[Subsanar cuando OBSERVADA]
  OWN --> DOCS[Documentos autorizados]
  ROLE -->|ADMINISTRADOR| ADMIN[Panel administrativo]
  ADMIN --> QUEUE[Bandeja de solicitudes]
  QUEUE --> EXP[Expediente administrativo]
  EXP --> REVIEW[Iniciar revisión / observar]
  EXP --> DECISION[Aprobar o rechazar]
  EXP --> DOCREVIEW[Consultar/revisar documentos]
```

## Vistas y estado

| Vista/acción | Rol | Integración actual | Brecha conocida |
|---|---|---|---|
| Login y sesión | APODERADO / ADMINISTRADOR | Supabase Auth en React, recuperación de sesión, perfil y roles desde `/api/v1/auth/me`. | No se debe confundir test con mocks con login remoto; conservar evidencia manual real por separado. |
| Catálogo, tipos y vacantes | Ambos según UI/endpoint | Servicios REST para catálogo académico, tipos y vacantes; conserva IDs de backend. | Catálogos no cubren fechas/calendario ni administración integral de periodos. |
| Nueva matrícula | APODERADO | Formulario con selección de tipo/vacante, datos del DTO, resumen e Idempotency-Key. | No carga documentos en el mismo formulario; usa panel documental por solicitud. |
| Mis solicitudes | APODERADO | Lista, estados, detalle propio, observaciones y subsanación. | Sin notificaciones automáticas ni constancia. |
| Documentos del expediente propio | APODERADO | Metadatos, carga versionada, disponibilidad/revisión y descarga firmada por endpoint autorizado. | Informe real completo de carga/descarga/aislamiento no consolidado en la documentación. |
| Bandeja | ADMINISTRADOR | Lista conectada, filtros locales y navegación independiente al expediente. | Filtros son locales, no consultas del servidor; endpoint sin paginación. |
| Expediente | ADMINISTRADOR | Datos de solicitud, postulante/estudiante, vacante/periodo, requisitos, documentos e historiales separados. | La disponibilidad/verificación del archivo debe distinguirse de metadatos; reglas institucionales fuera del contrato siguen pendientes. |
| Revisión administrativa | ADMINISTRADOR | Inicio de revisión, observación, aprobación y rechazo mediante endpoints. | No se afirma una ejecución de navegador reciente en esta actualización. |
| Revisión documental | ADMINISTRADOR | Herramientas para descargar y registrar decisión OBSERVED/APPROVED con historial por documento. | No equivale a IA ni a una decisión automática; IA sigue DIFERIDA. |

## Seguridad y estados de interacción

El frontend reutiliza AuthProvider y `apiFetch`; los servicios envían Bearer token y conservan códigos/cuerpos de error. Las rutas/controles visuales son usabilidad: NestJS valida rol, titularidad, estado y recurso. Las vistas deben representar carga, vacío, error/reintento y conflicto; las escrituras no se reintentan automáticamente. No mostrar `storageKey`, credenciales ni URL firmadas de forma persistente.

## Fuera de alcance o pendiente

No se identificaron vistas funcionales para administrar cuentas/roles, CRUD general de estudiantes, calendario académico, configuración general, notificaciones, constancia, cursos/docentes, asistencia, notas, reportes ni portal de estudiante. La matriz maestra conserva sus IDs y estado. La IA (RF10/RF26/AC07/EQ-07/ADR-004) permanece DIFERIDA.
