# Sitemap de la demo TransporMap

**Estado:** base de navegación para el rediseño de interfaz  
**Audiencia:** transportistas y moderadores  
**Alcance:** demo local con API Spring Boot y datos sintéticos en memoria. El mapa y los reportes no representan el estado real de las vías.

## Principios de navegación

- La aplicación requiere una sesión; no hay consulta anónima.
- El transportista debe encontrar mapa, alertas y publicación sin recorrer menús profundos.
- La publicación es un flujo corto y tolerante a conexión irregular. La pantalla recuerda que no se debe interactuar mientras se conduce.
- La navegación de escritorio usa una barra lateral persistente; en móvil prioriza acciones frecuentes con barra inferior y menú de opciones.
- Las opciones de administración solo aparecen para el rol administrador y siguen protegidas por el backend.
- Se distinguen explícitamente los reportes publicados de los borradores locales pendientes o con resultado incierto.

## Mapa de navegación

```mermaid
flowchart TD
  A[Acceso a TransporMap] --> B{Sesión válida}
  B -->|No| C[Inicio de sesión / registro]
  B -->|Sí| D[Inicio]
  C --> D
  D --> E[Resumen: alertas recientes y actividad]
  D --> F[Mapa y alertas]
  D --> G[Publicar alerta]
  D --> H[Mis reportes]
  D --> I[Perfil y privacidad]
  D --> J{Rol administrador}
  J -->|Sí| K[Moderación]
  F --> F1[Filtrar por tipo y severidad]
  F --> F2[Buscar alertas cercanas]
  F --> F3[Consultar corredor aproximado A-B]
  F --> F4[Detalle, evidencia y confirmación comunitaria]
  G --> G1[Categoría, impacto y severidad]
  G --> G2[Ubicación, fecha observada y evidencia]
  G --> G3{Conectividad disponible}
  G3 -->|Sí| G4[Guardar y publicar en API]
  G3 -->|No| G5[Guardar borrador local]
  H --> H1[Mis alertas publicadas]
  H --> H2[Pendientes locales y reintento manual]
  K --> K1[Cola de reportes de abuso]
  K --> K2[Historial de decisiones]
  I --> I1[Editar alias]
  I --> I2[Estado de sesión y modo demo]
```

## Pantallas y responsabilidades

| Sección | Quién accede | Contenido y acciones | Datos/API |
|---|---|---|---|
| Acceso | Visitante sin sesión | Iniciar sesión, registro, recuperación; acceso de demostración solo en perfil demo local | Proveedor de identidad configurado |
| Inicio | Usuario autenticado | Resumen de alertas activas, recientes, pendientes propias y accesos directos | `GET /v1/alerts`, almacenamiento local de pendientes |
| Mapa y alertas | Usuario autenticado | Mapa, lista, filtros por tipo/severidad, cercanía por GPS/coordenadas, corredor aproximado A-B de 20 km de ancho, detalle, foto, confirmación y reporte de abuso | Listado, cercanía, confirmación, fotos y moderación; A-B filtra en el navegador las alertas cargadas |
| Publicar alerta | Usuario autenticado | Formulario guiado con categoría, impacto, severidad, descripción, ubicación, hora observada y foto opcional; guardar offline y enviar online | `POST /v1/alerts`, carga de foto; IndexedDB offline |
| Mis reportes | Usuario autenticado | Alertas propias, borradores sin enviar, reintentos de envío/foto, estado incierto y conservación/descartado informado | Feed con autoría + almacenamiento local aislado por cuenta |
| Moderación | Administrador | Métricas de demo, reportes de abuso, decisiones de ocultar/restaurar alertas o suspender/reactivar cuentas e historial | `/v1/admin/moderation/**`; métricas solo si están respaldadas por API |
| Perfil y privacidad | Usuario autenticado | Editar alias, revisar rol, sesión y límites de los datos demo; cerrar sesión con tratamiento de pendientes | `GET/PATCH /v1/me`, cierre de sesión |

## Composición por dispositivo

- **Escritorio:** encabezado de producto, navegación lateral con nombre de sección activa, área de trabajo y panel contextual. El mapa acompaña la lista en la sección de alertas.
- **Móvil:** encabezado compacto, contenido a una columna, botones táctiles amplios y navegación inferior para Inicio, Alertas, Publicar y Mis reportes; Moderación y Perfil quedan en un menú accesible. Los formularios no dependen de hover.
- **Seguridad vial:** aviso persistente de detenerse en un lugar seguro. La app no incentiva interacción durante la conducción; no ofrece comandos por voz ni navegación giro a giro en esta demo.

## Dirección visual aplicada

La interfaz usa una escalera de color basada en el tono verde azulado de la marca: el acento pleno queda para marcas pequeñas y acciones de mapa; sus tintes claros identifican navegación activa y estados. El espacio de trabajo usa una barra lateral en escritorio, navegación inferior en móvil, paneles con bordes discretos y tipografía de sistema con DM Sans como preferencia si está disponible. La pantalla de acceso explica el producto y la naturaleza sintética de los datos antes de entrar.

## Límites que deben permanecer visibles

- Los registros del backend demo viven en memoria y se reinician al detener Spring Boot.
- Los reportes offline se guardan en el dispositivo; no se publican hasta que el usuario los envíe con conexión.
- El filtro A-B compara en el navegador las alertas ya descargadas con una franja geométrica recta de 20 km de ancho (10 km a cada lado); no consulta un motor de rutas, no incorpora la red vial ni ofrece indicaciones de navegación.
- La cartografía depende del proveedor de teselas disponible; la ausencia de red debe conservar una alternativa legible en lista.
- No se anunciarán notificaciones push, datos oficiales de carreteras ni analítica histórica si no existe integración real que los respalde.
