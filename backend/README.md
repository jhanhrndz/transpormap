# Backend de TransporMap

## Arranque y autenticación

El Compose de la raíz levanta PostgreSQL/PostGIS, Spring Boot y React. Consulta el [README principal](../README.md) para preparar las variables, sembrar las cuentas de prueba y recorrer la sesión con PowerShell y curl.

La API usa acceso Bearer emitido por Spring Security y un refresh en cookie. `GET /v1/me` consulta el perfil activo y `PATCH /v1/me` cambia el alias. El registro local en `POST /v1/auth/register` crea cuentas con rol USER. Los secretos de firma y de base se proporcionan por entorno. Para PostgreSQL remoto, la URL JDBC requiere `sslmode=verify-full`.

```powershell
.\mvnw.cmd verify -Ppostgis-it -B
```

### Moderación (H6, experimental)

Las migraciones V5/V6 crean la cola de reportes, la bitácora y `resolved_at` para aplicar la retención aprobada. Un usuario activo puede reportar un objetivo ajeno; el mismo reportero no crea reportes repetidos para un mismo objetivo y puede crear hasta cinco reportes distintos en una ventana móvil de una hora. Los endpoints son `POST /v1/moderation/reports`, `GET /v1/admin/moderation/reports` y `POST /v1/admin/moderation/decisions` y `GET /v1/admin/moderation/decisions` (historial limitado y privado). La acción de ocultar/restaurar una alerta o suspender/reactivar una cuenta y su auditoría se guardan en una única transacción. La API revalida `state='ACTIVE'` y `role='ADMIN'` desde PostgreSQL; los claims del JWT no conceden privilegios. Se rechaza suspender al último administrador activo.

La provisión automática siempre crea cuentas `USER`; no existe endpoint de escalamiento. Para una demo local aislada, un operador que controle la BD debe asignar el rol a una identidad ya verificada, usando parámetros preparados y comprobando que se actualiza exactamente una cuenta. Nunca habilites una ruta HTTP que cambie `role`. La restauración de cuentas/alertas es una acción administrativa y queda en la bitácora; el historial de auditoría solo se consulta desde la ruta ADMIN y el panel PWA autenticado. Un proceso diario purga reportes resueltos y decisiones al cumplir 180 días; ajusta `TRANSPORMAP_MODERATION_AUDIT_RETENTION_DAYS` solo si la política aprobada cambia. El máximo de alertas nuevas por usuario/hora es cinco y se configura con `TRANSPORMAP_ALERTS_MAX_PER_ACCOUNT_PER_HOUR`; los reintentos idempotentes no gastan cuota. V5/V6 y las IT de H6 están implementadas; falta ejecutarlas en PostGIS real mediante `verify -Ppostgis-native-it` o `verify -Ppostgis-it`, configurar una cuenta ADMIN controlada y revisar privacidad/retención.
