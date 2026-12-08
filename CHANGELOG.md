# Changelog

Los cambios notables de TransporMap se registran aquí. El proyecto cuenta con una demo desplegada con datos sintéticos.

## Sin publicar

- Añade al README los enlaces al video y a la demo desplegada, y retira documentación de planificación obsoleta.

## Unreleased — 2026-11-24

- Completa el flujo local de revisión de envíos inciertos cuando la persona confirma que encontró la alerta: elimina únicamente el borrador y la evidencia local tras confirmación; no reenvía ni altera la alerta publicada.
- Carga Supabase Auth bajo demanda, evitando descargar el SDK cuando la demo no está configurada; el chunk inicial queda por debajo del umbral de 500 kB y los fallos de carga muestran el estado disponible.
- Instala la PWA standalone en Tecno CK7n / Android 14; el shell sigue disponible tras recargar sin conexión y Chrome concedió almacenamiento persistente en la prueba del dispositivo.
- Añade preparación de Chrome y ejecución de la suite Playwright al workflow de integración continua.
- Refuerza invariantes de dominio para reportes y decisiones de moderación.
- Implementa H6 de extremo a extremo: reportes, cola administrativa, acciones auditadas, consulta del historial y controles en el panel.
- Limita los reportes a cinco por cuenta y hora, evita duplicados y exige rol ADMIN activo persistido en base de datos.
- Verificación local: 121 pruebas backend, 96 unitarias frontend y 63 E2E de navegador pasan; las IT PostGIS requieren Docker y siguen pendientes.
- Registra resultados actuales y bloqueos de autenticación real y PostGIS en la documentación de pruebas.
