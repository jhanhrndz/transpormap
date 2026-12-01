# TransporMap — Plan integral de desarrollo y entrega

> La primera sección contiene el plan vigente según [AGENTS.md](../AGENTS.md). A partir de «Plan anterior» se conserva la bitácora histórica. Sus condiciones de Supabase, ejecución sin Docker y cola offline avanzada han quedado sustituidas.

## Plan vigente para la demo de portafolio

### Estado reanudable

- **R1.3** · Mapa compacto, continuidad del pin y su foco, avisos con pausa y cierre, navegación estable, validación del formulario de moderación y conflictos claros. El acceso sin cookie devuelve 401 sin gastar la cuota de renovación. Commits locales `45a9de0`, `fc5be53`, `528387e`, `b9b734a`, `9610eaf`.
- **R2.1** · Moderación usa JPA con bloqueos de fila y auditoría transaccional. Se retiró la purga y se conservaron las migraciones históricas. Commits `9f4ac7a`, `cdae5c4`.
- **R2.2** · Cola y detalle, búsqueda y decisiones con auditoría. Un reporte concurrente recibe el estado vigente. Suspender revoca familias de sesión y se mantiene el acceso a alertas ocultas solo para ADMIN. Commits `dd57364`, `1f07fe4`.
- **R2.3 / H6** · Registros de alertas ocultas y cuentas suspendidas, historial con reversión enlazada de una sola vez e indicadores de PostgreSQL. Commits `6d84a1a`, `917a329`.
- **H2** · Historial privado e independiente del feed con cursor por fecha de recepción e ID. La renovación de sesión conserva las páginas. PostGIS verificó marcas de tiempo iguales, inserción concurrente, visibilidad y reintentos. Chrome verificó dos cuentas y el mismo ID al repetir una publicación.
- **H3** · PostGIS comparte radio y filtros entre mapa y feed, con límites comprobados de 20 km, corredor de 1 km y borde exacto de la vista. Chrome comprobó la paridad en Cajamarca y que desplazar el mapa conserva un subconjunto del feed. Commits `eea6e83`, `b0f6e52`.
- **H4.1** · Confirmaciones migradas a JPA en `ee4e2b6`. La referencia JDBC de H3 y la suite posterior completa dieron 139 pruebas y 41 integraciones. Durante la transición ambos repositorios devolvieron el mismo voto y la misma marca temporal. La integración final verifica dos primeros votos concurrentes sin duplicados.
- **H4.2** · Cierre anticipado idempotente por autor o ADMIN, caducidad programada y reputación consultada en PostgreSQL. La integración de ciclo de vida comprueba ambos órdenes de la carrera entre voto y cierre. Commits `38688fa`, `842d618`, `161c9e2`.
- **Última base verde** · Desde `backend`, `.\mvnw.cmd -o clean verify -Ppostgis-it -B` pasó 141 pruebas y 42 integraciones. Desde `frontend`, `npm.cmd test` pasó 103, `npm.cmd run build` compiló y Chrome pasó 78 pruebas con datos controlados. `node node_modules/@playwright/test/cli.js test --config=playwright.live.config.ts --output=test-results/h4-live-final` pasó 18 recorridos reales con `TRANSPORMAP_LIVE_ORIGIN=http://localhost:5180` usando `compose.e2e.yaml`. Chrome DevTools en 5173 registró reputación 200, accesibilidad 100, LCP de laboratorio 725 ms y CLS 0,02. Capturas en `frontend/test-results/h4-live-final/`, `h3-live-final/`, `h2-live/` y `r23-live/` bajo el mismo directorio de resultados.
- **En curso** · H5, actualizaciones de alertas con SSE autenticado. Siguen README y guion, H7 y H8.
- **Supuestos** · Los recorridos que crean registros usan un volumen aislado. La demo pública y las cuentas de proveedores quedan sujetas a autorización expresa.

Una misma aplicación React, Spring Boot y PostgreSQL/PostGIS servirá el recorrido de cinco minutos y sus E2E. La dirección visual elegida es [Cabina de ruta](portfolio/prototipos/cabina.html). Su implementación en H1 comienza después de la revisión de la referencia JDBC. Las horas son estimaciones de trabajo efectivo, incluyen interfaz, pruebas y cierre de cada hito, y suponen un motor Docker operativo.

**Referencia JDBC previa a JPA, 24 de noviembre de 2026, devlop en 8c69537.** Desde backend se ejecutó `.\mvnw.cmd -o -Ppostgis-it verify -B` con Docker Engine 29.9.3. Reempaquetado correcto, 124/124 pruebas Surefire aprobadas. Failsafe ejecutó 17 integraciones contra Testcontainers/PostGIS: 16 aprobadas, 1 error al preparar los datos de JdbcModerationRepositoryIT, 0 omitidas. La segunda inserción en la prueba de retención repite la combinación reporter_id, target_type, target_id y PostgreSQL rechaza el duplicado antes de ejecutar la purga. Maven terminó con código 1 a las 21:01 de Bogotá tras 3 min 21 s. Al iniciar H1, corregir únicamente los datos de esa prueba, respetar la unicidad y repetir la suite JDBC antes de migrar usuarios. Conservar esta referencia histórica y añadir el resultado verde cuando se obtenga.

**Referencia JDBC verde para las migraciones.** El 24 de noviembre de 2026 a las 21:08 de Bogotá, en devlop, se repitió el mismo comando tras usar tres denunciantes distintos en los datos de la prueba de retención. Resultado local: 124 pruebas de Surefire y 17 integraciones de Failsafe aprobadas sobre PostgreSQL/PostGIS, cero omitidas, BUILD SUCCESS en 1 min 13 s. Se conservaron la restricción de unicidad y las aserciones de la prueba. Este es el resultado con el que se comparará la migración de usuarios.

| Hito | Entrega demostrable y aceptación | Horas |
|---|---|---:|
| H1 · Acceso y datos reales | Suite JDBC de referencia en verde. Compose en un comando, Flyway y seeder repetible, migración JPA de usuarios, registro, login, JWT de acceso, refresh rotatorio y roles con autorización por método. React consulta el API persistente, se retiran DemoApiController y DemoDataStore. Sistema de diseño reutilizable en el flujo de acceso. E2E de permisos y persistencia tras reiniciar; CI. | 41–58 |
| H2 · Alertas | Primero migrar alertas. Ampliar el seeder a 30–50 alertas sintéticas realistas, distribuidas por los principales corredores de Colombia para que mapa, cercanía y corredor A–B tengan datos representativos. Publicar, filtrar, paginar y localizar en el mapa; demostrar reintentos concurrentes, cursor estable y respuesta ante clave reutilizada con otro contenido. | 24–34 |
| H3 · Geoespacial | Elegir origen y destino en el mapa, consultar corredor A–B o cercanía contra PostGIS. Probar interior, exterior y límite; explicar al usuario la geometría utilizada. | 12–18 |
| H4 · Comunidad | Primero migrar confirmaciones. Voto único, reputación y expiración programada. Comprobar dos sesiones y el cruce entre voto y cierre con transacciones independientes. | 14–20 |
| H5 · Tiempo real | SSE autenticado. Una segunda sesión recibe la publicación tras el commit y recupera novedades tras reconectar sin duplicados. | 8–14 |
| H6 · Moderación | Primero migrar moderación. Reportar, decidir, conservar historial y consultar indicadores desde un endpoint de agregación. Probar autorización, atomicidad y decisiones concurrentes. Retirar la purga histórica. Dos decisiones simultáneas sobre el mismo reporte producen una resolución y una entrada de auditoría; la segunda petición recibe un conflicto. | 18–26 |
| H7 · Offline mínimo | Instalar la PWA, leer últimas alertas con antigüedad visible y reenviar pendientes al reconectar con hora original y clave estable. Comprobar una fila aun perdiendo la respuesta del servidor. | 12–18 |
| H8 · Entrega | Recorrido completo, seguridad, rendimiento básico, Actuator, logs, cobertura, accesibilidad y capturas. Ensayar arranque limpio. Adelantar README, guion y despliegue autorizado para la versión presentable. | 16–24 |
| **Total** | **14,5–21,2 semanas a 10 h por semana.** No incluye esperas externas, reparación del entorno ni selección de la dirección visual previa a H1. | **145–212** |

**Sistema de diseño en H1.** Se añaden 12–18 h a la estimación inicial: 3–4 h para tokens semánticos y temas claro/oscuro, 5–8 h para componentes de navegación, formularios, diálogo y estados de carga, vacío, error y éxito, y 4–6 h para integrarlos en acceso y verificar contraste, teclado y adaptación móvil/escritorio. H2–H7 aplican estas piezas dentro de sus horas de interfaz.

**Cierre de H1 (E5).** Actualizar el README para describir los flujos que funcionan y cómo reproducirlos. Retirar las referencias obsoletas a la autenticación externa, la cola con fotos y la retención de 180 días como capacidad de la demo.

**Pendientes visibles desde E3.** H2 incorpora el historial personal completo. «Mis reportes» muestra las alertas propias del listado disponible. H3 incorpora el endpoint PostGIS del corredor A–B. H6 incorpora las métricas de moderación agregadas. Mientras tanto, el panel indica que sus cifras corresponden a los elementos cargados.

**H2 · Diseño previo del selector y del feed.** Validar primero la [maqueta Cabina de ruta](portfolio/prototipos/cabina-feed-ubicacion.html) en escritorio y móvil, incluidos carga, vacío, error y éxito. La implementación espera la aprobación de la maqueta.

- **Selector al publicar.** Elegir la ubicación mediante un pin arrastrable y el botón «Usar mi ubicación». Ocultar las coordenadas del flujo normal, con opción de detalle avanzado. Incluir «Referencia del lugar» opcional para un kilómetro o punto reconocible de la vía. Permitir seleccionar el punto manualmente si falla o se rechaza la geolocalización.
- **Feed de una columna.** Mostrar avatar, autor, hora relativa, etiquetas de tipo e impacto, descripción y foto grande cuando exista. Incluir barra compacta de acciones y conteos accesibles por tarjeta, y «Cargar más» al final. Los comentarios quedan fuera del alcance.

**Restricción de alojamiento.** Mantener frontend y API bajo un mismo origen HTTPS con reenvío de `/v1` a Spring Boot. Evaluar únicamente combinaciones capaces de servir ambos desde el mismo origen, sea desde un servicio compartido o con un proxy.

**Riesgo de H8.** Las cuentas públicas de demostración permiten que visitantes alteren datos compartidos. Evaluar un reinicio periódico de datos sintéticos o permisos limitados para la cuenta pública. Revisar este riesgo antes de habilitar un enlace abierto, aunque el primer despliegue se adelante a H1 o H2.

**Despliegue temprano y versión presentable.** Al cerrar H1, como tarde H2, contrastar documentación oficial vigente de opciones gratuitas de JVM y PostgreSQL/PostGIS. Recomendar una combinación indicando arranque en frío, suspensión, memoria, cuotas y límites de base de datos. Antes del primer despliegue y de publicar cada actualización se requiere autorización explícita. Cada entrega autorizada actualizará la misma demo. La versión presentable reúne H1–H5 y adelanta de H8 el README, el guion de cinco minutos y el despliegue verificable mediante un enlace público. Reservar 5–8 h del presupuesto existente de H8 para esta investigación y entrega temprana. Estimación acumulada hasta esa versión: 104–152 h. H6 y H7 la amplían.

**Migración distribuida (35–50 h ya incluidas).** Base de pruebas y usuarios en H1 (10–14 h), alertas en H2 (10–14 h), confirmaciones en H4 (5–7 h), moderación en H6 (7–10 h) y comprobaciones transversales repartidas (3–5 h). Los agregados aún pendientes siguen operando con JDBC en la misma base. Cada migración empieza con la suite completa en verde, conserva las aserciones de comportamiento, cambia el adaptador, ejecuta la suite sobre PostGIS, retira JDBC y repite la verificación sobre el resultado final.

Flyway gobierna el esquema, Hibernate lo valida y open-in-view queda desactivado. Transacciones en servicios, lecturas con DTOs/proyecciones, EntityGraph para asociaciones necesarias y prueba de número de consultas para detectar N+1. Specification para filtros dinámicos, Version para detectar actualizaciones obsoletas y Lock pesimista para las operaciones que deban serializarse. Las restricciones únicas, la huella del contenido y los contratos de reintento se conservan. Reservar SQL nativo para operaciones espaciales complejas y explicar su motivo junto a la consulta.

Playwright recorrerá el stack real con semilla conocida, dos sesiones cuando corresponda y comprobaciones de persistencia. Los mocks quedan en la suite visual. Cada hito requiere pruebas verdes, evidencia reproducible, estados de interfaz verificados en móvil y escritorio, README y OpenAPI actualizados, y aprobación antes del siguiente.

**Línea de corte propuesta, en orden:** (1) diferir todo H7; (2) limitar H6 a indicadores esenciales de abiertos y resueltos, aplazando desgloses; (3) limitar H4 a una puntuación de reputación verificable, aplazando el detalle de su evolución. Mantener las pruebas de concurrencia y acceso, el mapa, el corredor, SSE y la trazabilidad de moderación.

## Plan anterior · Objetivo y criterio de “100 %”

Entregar una demo pública de portafolio completa, utilizable y documentada que permita a transportistas registrados consultar y publicar alertas viales comunitarias, incluso con conectividad irregular, y que permita al administrador moderar y observar la demo. “100 %” significa cumplir el alcance aprobado y sus criterios verificables; no significa servicio vial certificado, cobertura de todo Colombia, disponibilidad comercial ni funciones expresamente fuera de alcance (navegación giro a giro, mapas regionales descargables o comentarios).

## Estado de partida

- Rama de trabajo: `devlop`; cambios locales sin publicar. Por instrucción de JhanDev, no se hará push. `main` no contiene la integración del producto nuevo.
- H0: documentación y contrato en evolución; persisten la verificación de proveedores/costos, cuenta externa real, privacidad de datos y riesgo de referencias históricas del repositorio.
- H1: backend y cliente tienen implementación sustancial: Supabase Auth configurable, provisión de cuenta, JWT, API protegida, migración PostGIS privada, persistencia, idempotencia, filtros, mapa, publicación y CI existente. `mvnw verify` y pruebas del frontend/build pasan localmente. **No cerrar H1 aún:** Testcontainers/PostGIS falla por falta de Docker en esta máquina, no se ha ejecutado el E2E contra API y base reales, no hay configuración de proyecto/cuenta Supabase, y falta revisión/validación operativa. La API conserva `transpormap.api.enabled=false` por defecto.
- H2: hay reglas, migración, repositorio, endpoints y confirmaciones propias embebidas en cada alerta (sin solicitud HTTP por elemento); falta integración completa verificada con cliente/cuenta/PostGIS y cierre/retirada/retención del ciclo de alerta.
- H3: lista/mapa y consulta cercana de 20 km (máximo 100 km), selección manual/GPS puntual y filtros de categoría/severidad están implementados; SQL y migración no se han ejecutado en PostGIS. Consulta por ruta A–B y validación física del GPS en Android siguen pendientes.
- H4: edición del alias propio con `PATCH /v1/me`, limitada por `issuer` + `subject` y cuenta activa; UI de alta por correo y recuperación/cambio de contraseña de Supabase Auth. El estado de recuperación queda ligado al subject en sessionStorage, sobrevive a la carrera de suscripción/recarga y a un `SIGNED_IN` repetido de la misma cuenta; se limpia al cambiar de cuenta, iniciar sesión explícitamente o cerrar sesión. El cierre de sesión de Supabase usa alcance local. API, cliente y dobles de navegador pasan; falta cuenta/SMTP real, política y constancia de consentimiento, verificación del correo con el proveedor, suspensión operativa y flujos administrativos.
- H5 offline/fotos (código local sustancial; validación con cuenta real pendiente): perfil y feed general por cuenta en IndexedDB; autorización offline hasta 7 días, invalidación al vencer/revocar y shell de producción precacheado sin API/fotos. La cola permite varios borradores y fotos JPEG sanitizadas (máximo 5 MiB de entrada/salida), envío individual explícito tras revalidar, idempotencia, recuperación bajo lock, revisión manual ante incertidumbre y aviso a 30 días sin borrar. Un intento incierto bloquea nuevas publicaciones: si la persona encuentra la alerta puede borrar explícitamente solo la copia y evidencia locales; si no, conserva el intento sin reenvío. Al cerrar sesión se ofrece conservar o descartar la cola por cuenta; fotos rechazadas definitivamente se conservan para revisión sin reintento. PWA standalone, shell offline, almacenamiento persistente concedido y cuota/uso observados se comprobaron en Tecno Android 14; falta probar sesión real, cola y fotos privadas con proveedor/backend.
- H6: reportes deduplicados, máximo configurable de cinco alertas y cinco reportes de abuso por cuenta/hora, cola/panel, decisiones auditadas e historial ADMIN. La tarea diaria elimina reportes resueltos y auditorías al cumplir 180 días desde resolución, según la política de retención aprobada; las confirmaciones comunitarias actuales aportan señales de vigencia sin puntuación individual. Los 180 días provienen de la retención aprobada en `docs/01-requisitos.md`; el responsable debe mantener la revisión de finalidad y solicitudes de titulares antes de habilitar datos reales. H6 sigue abierto hasta ejecutar IT PostGIS y revisar el panel con cuenta ADMIN real.
- Legado: aplicación Swing/Ant/Oracle conservada como referencia; no se migran datos porque la base original se perdió. JxBrowser y su licencia fueron retirados del código activo y de las historias saneadas.

Las versiones exactas de código, CI y entorno se vuelven a comprobar al inicio de cada fase. Un resultado previo no prueba el estado actual.

## Arquitectura y restricciones comunes

- Cliente PWA React/TypeScript; API Java/Spring Boot como monolito modular; PostgreSQL/PostGIS; identidad externa validada por Spring y autorización propia del dominio.
- Las elecciones de proveedores siguen condicionales. Antes de conectar una cuenta o publicar datos se verifica precio, necesidad de tarjeta, límites, pausa, almacenamiento, exportación, privacidad y control efectivo para evitar cargos. Sin evidencia de COP $0, el despliegue afectado no se habilita.
- Todas las alertas y fotos requieren sesión. No habrá endpoints alternativos públicos, usuarios demo con privilegios, datos falsos presentados como reales ni claves en el cliente o repositorio.
- Tratar localización y fotos como datos sensibles del producto: minimización, consentimiento, política/aviso de privacidad, retención y atención de solicitudes; la revisión de cumplimiento de Ley 1581 requiere validación humana adecuada y no se declara certificación legal.
- Mantener el legado reconocible y documentar la correspondencia de su modelo/categorías; no arrastrar fallos ni dependencias incompatibles.
- Cada incremento: alcance pequeño, pruebas primero, documentación y OpenAPI actualizados, análisis de seguridad apropiado, revisión independiente, commit convencional y CI verde. No mezclar tareas no relacionadas.

## Fases y puertas de salida

Las horas son rangos de trabajo individual a unas 10 h/semana; son estimaciones, no fechas comprometidas. Algunos gates dependen de servicios externos, acceso a cuentas y dispositivo.

| Fase | Estimación | Resultado demostrable | Criterio para cerrar |
|---|---:|---|---|
| **0. Reconocimiento y control del legado** | Completada; revalidación 2–4 h | Inventario, modelo inferido, riesgos, licencias, historia y correspondencia legado/nuevo. | `docs/00-informe-reconocimiento.md` y trazabilidad revisados; secretos históricos tratados como comprometidos; origen/licencia de activos identificada o activo excluido. |
| **1. Descubrimiento** | Completada | Decisiones de producto y uso acordadas con JhanDev, incluyendo PWA, cuentas, actividad del conductor, offline y demo de portafolio. | Resumen de fase 1 aprobado. |
| **2. Requisitos** | Completada | Historias, roles, alcance, privacidad, accesibilidad, reglas de alerta, retención y fuera de alcance. | `docs/01-requisitos.md` aprobado como fuente de verdad. |
| **3. Stack y arquitectura** | Completada con condiciones abiertas | ADR, diagramas, API preliminar, modelo modular y comparación de alternativas. | `docs/02-stack-y-arquitectura.md`, ADRs, arquitectura frontend/backend y contrato coordinados; bloqueos externos visibles. |
| **4. Planificación** | Aprobada | Roadmap y definición de terminado. | Aprobación explícita ya concedida. |
| **5. H0 — Puertas de viabilidad y definición ejecutable** | 8–16 h | Proveedores y cuotas actualizados; OpenAPI coherente; decisiones de identidad, fotografías, offline tardío, retención y costo cerradas o alternativas locales definidas. | Evidencia fechada y referencias primarias; pruebas estructurales del contrato; ningún proveedor con riesgo de facturación habilitado por defecto; riesgos que requieren elección del usuario se elevan antes de implementar dependencias. |
| **6. H1 — Esqueleto andante autenticado** | 45–70 h | En entorno de integración: usuario real de prueba/sesión, crea alerta, API la persiste en PostGIS y el mismo registro se lista y marca en mapa. CI valida cliente, backend, contrato e integración. | E2E autenticado completo; anónimo denegado; roles comprobados; idempotencia/reintento; validación geográfica y horaria; lista y marcador comparten IDs; revisión independiente; despliegue de demo solo tras gate de costo. Si proveedor/costo bloquea identidad o hosting, se documenta ese límite y no se falsea “completo”. |
| **7. H2 — Dominio de alertas y confianza comunitaria** | 25–40 h | Ciclo de vida, categorías, severidad/impacto, confirmaciones, vigencia 24/72 h, expiración y retirada; historial básico. | Pruebas de estados y concurrencia; cada usuario solo una confirmación vigente según reglas; no se modifica hora de observación; vencidas/retiradas no reaparecen; errores y permisos cubiertos por API/E2E. |
| **8. H3 — Ubicación, mapa y consulta por ruta/cercanía** | 25–45 h | Filtros; proximidad 20 km y corredor 1 km alrededor de geometría de ruta; selección manual de ubicación; mapa con alternativa de lista si proveedor falla. | Consultas validadas en PostGIS real y límites geográficos; integración de rutas sujeta a cuotas/licencia/cobertura; atribución visible; no afirmar que rutas son seguras o aptas para carga; pruebas de precisión en bordes y fallback. |
| **9. H4 — Identidad, perfiles y administración** | 20–35 h | Alta, verificación, acceso, recuperación, perfil ordinario y rol administrador/moderador. | Flujos de correo verificados con proveedor autorizado; autorización en backend; enumeración de cuentas y escalamiento de rol probados; suspensión efectiva en línea; privacidad de perfil y procedimiento para cuenta de demo documentados. |
| **10. H5 — Offline, sincronización y fotos** | 40–65 h | Sesión local limitada según política aprobada, lectura cacheada autorizada, borradores durables, cola de salida, sincronización idempotente y foto pendiente; expiración de sesión y cambio de cuenta seguros. | E2E de caída/reconexión, cierres, reintentos, pérdida de respuesta, 410/revocación, dispositivo sin espacio y sesión expirada; revisar decisión aprobada de reporte antiguo incierto (conservar borrador/foto y pedir revisión manual); aislamiento entre cuentas; validar Tecno Android 14 físico. Sin prometer mapa offline. |
| **11. H6 — Moderación y mitigación de abuso** | 20–35 h | Reportar abuso, revisión/ocultamiento/retirada con motivo y actor, límites de publicación y señales de reputación prudentes. | Roles y auditoría probados; límites documentados y configurables; medidas proporcionales sin publicar ubicación personal; no se etiqueta como falsa una alerta solo por votos bajos; revisión manual del flujo de moderación. |
| **12. H7 — Notificaciones, métricas y calidad operativa** | 25–45 h | Novedades mientras cliente activo; evaluación separada de push; panel administrativo básico y métricas agregadas. | Umbral de aviso p95 aprobado medido con dos clientes; cuotas bajo control; fallas identificadas sin filtrar PII; push solo se incluye si proveedor, navegador y costo pasan gate; panel no filtra información sensible. |
| **13. H8 — Endurecimiento, recuperación y entrega** | 40–65 h | Seguridad, accesibilidad, carga, backup/restauración, rollback, documentación y material de portafolio. | Matriz final de pruebas; WCAG y revisión manual razonable; objetivos RNF medidos; restore de BD y objetos probado con RPO/RTO observados; escaneos sin hallazgos críticos sin resolver; README, instalación, operación, privacidad, manual, ADR, OpenAPI y changelog; capturas/video sin PII. |
| **14. Integración final en `main`** | 4–8 h | Versión etiquetada, rama principal sincronizada y demo identificada públicamente como demo de portafolio. | Todas las fases aplicables cerradas, PR de `devlop` a `main`, CI verde, aprobación final de JhanDev y rollback/versión documentados. No hacer merge antes de esa aprobación. |

**Total estimado restante:** aproximadamente **250–425 horas** más esperas de proveedores y verificación de cuentas, equivalente a unas **25–43 semanas** a 10 horas semanales. Rango amplio porque identidad, correo, almacenamiento, offline seguro y cuotas gratuitas aún requieren comprobación. La estimación se revisa al cerrar H0 y después de H1; no se acorta ocultando trabajo de pruebas o documentación.

## Orden de ejecución dentro de una fase

1. Seleccionar una historia de usuario pequeña del backlog aprobado y vincularla a su criterio de aceptación.
2. Identificar interfaces/API, datos personales, proveedor afectado y riesgos; si existe una decisión abierta, resolverla antes de que el código dependa de ella.
3. Escribir prueba que falle por el comportamiento esperado; ejecutar y registrar el fallo pertinente.
4. Implementar lo mínimo en el módulo correcto; no añadir dependencias/servicios sin ADR y control de costo.
5. Ejecutar pruebas unitarias, integración PostGIS con contenedor, contrato, frontend y E2E según alcance; no marcar como aprobada una prueba que no pudo ejecutarse.
6. Revisar diff, secretos, dependencias, accesibilidad y documentación. Solicitar revisión independiente del cambio antes de integrarlo.
7. Commit convencional en `devlop`; PR/checklist incluso siendo proyecto individual; CI requerido verde. Publicar demo solo cuando las condiciones del proveedor estén verificadas.
8. Actualizar fase, evidencia, limitaciones y siguientes tareas en `docs/03-plan-y-roadmap.md` y este documento. Cerrar la fase únicamente contra su puerta de salida.

## Definición global de terminado (DoD)

- Criterio de aceptación reproducible vinculado a requisito aprobado y evidencia en CI o registro manual.
- Validación server-side; autorización comprobada para recurso y rol; errores recuperables y mensajes de estado honestos.
- Cobertura de pruebas del dominio propio ≥80 % como meta del proyecto, con denominador y exclusiones explicados; integración contra PostGIS real para persistencia espacial; E2E de flujos críticos.
- Sin secretos en código/logs/artefactos; escaneo de secretos y dependencias registrado; riesgos críticos tratados o producto no liberado.
- UI usable con teclado, foco y lector de pantalla en lo aplicable, tamaños táctiles adecuados y estados de red/guardado explícitos. Nunca invita a interactuar mientras se conduce.
- Migraciones, API, documentación, ADRs y datos sintéticos actualizados; configuración reproducible sin claves reales.
- CI verde, revisión independiente completada, commit convencional y rollback descrito.
- Despliegue público accesible solo si costo COP $0/control de gasto y privacidad están demostrados. Si una cuota puede facturar automáticamente, queda bloqueado hasta resolverla.

## Backlog transversal priorizado

1. **P0 — H0 restante:** verificar proveedor/costo/privacidad, cerrar contrato y reglas de incertidumbre/retención, confirmar estado GitHub remoto y resolver riesgos de secretos históricos en forma documentada.
2. **P0 — H1:** persistencia, cuenta activa, crear/listar alertas y mapa, API segura, entorno E2E y demo reproducible.
3. **P1 — H2/H3:** confianza, expiración, mapa y consultas geoespaciales/ruta.
4. **P1 — H4/H5:** ciclo completo de cuenta; offline, idempotencia, fotos privadas y pruebas en Android.
5. **P1 — H6:** moderación, auditoría, rate limiting.
6. **P2 — H7:** notificaciones condicionadas, panel/estadísticas/observabilidad.
7. **P0 de liberación — H8:** seguridad, accesibilidad, carga, restauración, manuales, video/capturas y checklist de demo.

## Evidencia de avance

Registrar en el PR o `docs/operacion/` por incremento: fase/historia, commit, comandos ejecutados y resultado, entorno/versiones, pruebas no ejecutadas y causa, enlace CI, revisión, limitación y riesgo residual. No escribir “funciona”, “seguro”, “offline” o “producción” si el escenario específico no se ha probado. Mantener el tablero/backlog alineado con este documento; las tareas se marcan como completadas solo al cumplir su puerta.

### Bitácora de ejecución local (2026-11-23)

- H1: implementación local parcial amplia; `backend: mvnw verify` pasó 94 pruebas; frontend pasó 62 pruebas unitarias, build/typecheck y 28 E2E en Chrome con dobles. Ninguna cifra prueba integración real con proveedores.
- H2: V2, reglas, repositorio, confirmaciones autenticadas y contadores; el estado propio de confirmación va integrado en la consulta paginada, evitando una solicitud HTTP por alerta. Falta cerrar reglas de estado/cierre/retención. Las IT PostGIS no corren: Docker Desktop está instalado, pero no hay daemon.
- H3: filtros de categoría/severidad en lista/cercanía, radio cercano por PostGIS (20 km default, 100 km máximo), mapa/ubicación GPS de una sola lectura y fallback manual. El shell se probó en Chrome Android 14; migraciones/consultas PostGIS, GPS en dispositivo, consulta A–B real y proveedor siguen pendientes.
- H4: alias editable desde React y `PATCH /v1/me`; el repositorio restringe la modificación a la identidad autenticada y cuenta activa. CORS, 401/403 y rechazo de `202` no confirmado tienen cobertura. Falta alta/recuperación reales, administración y suspensión operativa.
- Verificación local actualizada (2026-11-24): `backend: .\mvnw.cmd verify -q` terminó con código 0: 124 pruebas Surefire, 0 fallos/errores; este verify compila IT pero no las ejecuta. La prueba dirigida de encapsulamiento falló antes del cambio y pasó tras la corrección. `frontend: npm.cmd test` completó 96/96, `npm.cmd run build` y typecheck finalizaron correctamente; Playwright Chrome completó 64/64 reutilizando el listener de pruebas ya activo en `127.0.0.1:4179`. El build midió 299.35 kB inicial (90.19 kB gzip), SDK de autenticación bajo demanda 222.35 kB (57.74 gzip) y Leaflet 148.60 kB (43.32 gzip), sin chunk sobre 500 kB. En Tecno CK7n Android 14 / Chrome 157, viewport de pestaña 360×708 DPR 3: manifiesto 200, iconos PNG 192 y 512 válidos, cero errores de manifiesto según CDP, service worker controlador, shell/assets en caché, API excluida, sin overflow horizontal y recarga offline conserva TransporMap. Se instaló y abrió también el WebAPK `org.chromium.webapk.a8d081be7939987e3_v2` en ventana standalone; allí se verificó controlador de service worker, manifest, recarga offline y ausencia de overflow. La cuota de almacenamiento informada fue 10,738,364,810 bytes, uso 946,570 bytes; `navigator.storage.persist()` obtuvo permiso (`persisted=true`). Estas pruebas no acreditan que el navegador nunca borre datos, una sesión real ni cola/foto autenticadas. `mvnw verify -Ppostgis-it` ejecutó 11 IT y todas fallaron al iniciar Testcontainers por ausencia de daemon Docker; las 3 IT de H6 siguen sin ejecución contra PostGIS; se agregó un perfil nativo de Windows para poder ejecutarlas sin Docker. OpenAPI YAML se parseó con SnakeYAML tras las rutas nuevas; falta validar semántica contra OpenAPI 3.1. No se hizo push ni despliegue.
- Riesgos abiertos de H1–H3: ejecución Testcontainers; E2E con JWT firmado y PostGIS real; inspección de permisos efectivos del proyecto Supabase; cuenta/proyecto, correo confirmado y condiciones actuales; revisión del cursor (no es secreto ni frontera de autorización); cobertura/límites y métricas. No hay despliegue ni se hizo push.
- Docker Desktop 4.100.0 / CLI 29.9.3 se instaló, pero `docker info` falla porque no existe `//./pipe/docker_engine`; el servicio está detenido. WSL no está instalado y el firmware reporta virtualización deshabilitada. El perfil PostGIS tuvo 11 errores de Testcontainers. Se requiere activar Intel VT-x en BIOS/UEFI, habilitar WSL 2 y reiniciar antes de repetir; SQL, Flyway, roles y consultas no quedan acreditadas por compilación ni por mocks.
- H4/H5 en curso: alta y recuperación Supabase probadas solo con dobles; todavía no hay proyecto, SMTP, consentimiento de privacidad ni cuenta real. El cliente guarda perfil, feed y cola por identidad autenticada; limita la autorización offline a siete días y oculta la copia tras una denegación o revocación. Los reportes quedan guardados antes del envío; los borradores se envían solo con acción deliberada y el resultado incierto queda bloqueado para revisión manual, sin reenvío automático. Las fotos se convierten a JPEG, se limitan a 5 MiB de entrada y salida, se conservan offline en IndexedDB y se cargan después de aceptar la alerta. El servidor normaliza, valida, limita el cuerpo y sirve la evidencia con autenticación; no se cachea en el service worker. Un fallo de foto no revierte una alerta ya aceptada.
- H5 tiene automatización local y comprobación física de PWA instalada/standalone, shell offline, almacenamiento persistente y cuota reportada. La cola autenticada aún no está validada con proveedor/backend real: no hay cuenta ni proyecto Supabase configurado. La integración PostGIS también está pendiente; Docker requiere WSL 2 y VT-x activado en BIOS/UEFI. No se sustituyen esas comprobaciones por una afirmación de aprobado.
- H6 (2026-11-24): V5/V6, límites transaccionales de publicaciones/reportes, decisiones e historial administrativo, y limpieza programada a 180 días de reportes resueltos/auditoría. La suite estándar no ejecuta IT; Docker/WSL no están disponibles. Quedan prueba real PostGIS y revisión manual con cuenta ADMIN de proveedor real. Se agregó `postgis-native-it` para ejecutar las tres pruebas H6 contra PostgreSQL/PostGIS nativo en loopback, sin Docker, WSL ni cambios de BIOS; falta instalar PostGIS y ejecutar ese perfil.
- CI está configurado para ejecutar frontend unitario, Playwright Chrome, build y `mvnw verify -Ppostgis-it` en GitHub Actions. No hay ejecución remota verificada porque no se ha hecho push; la suite completa PostGIS local sigue condicionada a Docker; H6 puede verificarse con PostGIS nativo sin Docker.

## Decisiones que siguen requiriendo control de JhanDev

- Elección/alta y autorización de cualquier proveedor que requiera cuenta, verificación, tarjeta o riesgo de cargo.
- Cambios a requisitos aprobados, alcance, retención, tratamiento de titulares o comportamiento de identidad/reintentos.
- Aceptación de limitaciones si una condición gratis o de privacidad impide desplegar la demo completa.
- Merge final `devlop` → `main` y presentación de la demo como terminada.

## Documentación fuente

- [Requisitos](01-requisitos.md)
- [Stack y arquitectura](02-stack-y-arquitectura.md)
- [Roadmap H0/H1 y backlog detallado](03-plan-y-roadmap.md)
- [Plan de pruebas](04-plan-pruebas.md)
- [Arquitectura detallada de frontend](05-arquitectura-detallada-frontend.md)
- [Arquitectura detallada de backend](06-arquitectura-detallada-backend.md)
- [Planes de implementación H1](planes/h1-backend.md) y [cliente H1](planes/h1-cliente.md)
- [Contrato OpenAPI propuesto](api/openapi-propuesta.yaml)
