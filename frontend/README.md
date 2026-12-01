# Cliente de TransporMap

React usa la API Spring Boot bajo el mismo origen. Compose reenvía `/v1` desde el proxy del frontend. Al cargar la aplicación, React intenta recuperar la sesión con una cookie segura y mantiene el JWT de acceso en memoria. Las mutaciones de sesión incluyen el encabezado CSRF. El registro local habilita el acceso con el rol de transportista.

El mapa usa Leaflet y los mosaicos públicos de OpenStreetMap como proveedor sustituible y de mejor esfuerzo; muestra atribución y mantiene la lista cuando falla. No descarga áreas de forma anticipada ni guarda mosaicos explícitamente para uso offline. El navegador gestiona su caché HTTP normal conforme a la [política de uso de mosaicos de OSM](https://operations.osmfoundation.org/policies/tiles/). Las solicitudes de mosaicos revelan al proveedor la región visualizada y la dirección IP: esta dependencia debe revisarse antes de habilitar datos reales.

Para un reporte, «Usar mi ubicación» solicita una sola posición al navegador solo cuando la persona pulsa el botón. El permiso se concede o deniega mediante el navegador; no hay seguimiento continuo. Las coordenadas permanecen editables, no reemplazan cambios manuales hechos durante la consulta y se envían solo al publicar el reporte. El botón requiere un contexto seguro y un dispositivo/navegador con geolocalización. Si no hay permiso, disponibilidad o la consulta agota el tiempo, se conserva la entrada manual. Las pruebas automatizadas usan ubicaciones simuladas; sigue pendiente probar GPS real en Android.

La consulta cercana dispone de un punto manual o una captura puntual opcional y envía el centro al backend solo cuando se pulsa «Buscar alertas cercanas». Solicita alertas activas en un radio de 20 km; el cursor de esa consulta solo se conserva en memoria. Un error de red se presenta como error, no como ausencia de alertas. La implementación geoespacial del servidor aún requiere pruebas con PostGIS real; no se ha validado cobertura ni precisión en carretera.

Las publicaciones permiten indicar «Sigue vigente», «Ya no está vigente» o retirar la confirmación propia. La interfaz consulta la respuesta propia y la autoría al servidor antes de habilitar los controles; el servidor sigue siendo la autoridad para decidir si la cuenta puede confirmar. Un recuento comunitario no verifica el evento. Los datos se vuelven a consultar tras cada operación y también ante un resultado incierto. Falta probar el flujo completo contra PostGIS y cuentas reales.

Los filtros disponibles son categoría y severidad, tanto para la lista general como para la consulta cercana. Al cambiarlos se inicia una consulta sin cursor previo. El servidor actual no admite filtrar la lista general por vigencia, por lo que no se ofrece ese control todavía.

El envío guarda primero cuerpo y clave bajo la identidad recibida y usa el coordinador con Web Locks. Una respuesta HTTP 200 o 201 con los campos requeridos se registra como aceptada antes de indicarla; un 400 se registra como rechazado y conserva el formulario para corregirlo. Los demás errores se tratan de forma conservadora como inciertos. Al volver a entrar, los intentos pendientes de la cuenta se muestran para revisión; los inciertos bloquean nuevas publicaciones y no se reenvían automáticamente. Si la persona encuentra la alerta publicada, puede confirmarlo y borrar explícitamente el reporte y la foto locales, sin modificar la alerta remota. Si no la encuentra, se conserva el intento y siguen bloqueadas las nuevas publicaciones: el backend aún no ofrece consulta por `clientReportId` que permita resolver el caso con seguridad. Los rechazados siguen visibles como referencia al crear un reporte corregido, con identidad nueva. No se ha probado el flujo con un backend, proveedor real ni en Android.

El cliente comprueba formato, calendario y rango de zona de la hora de observación sin cambiar el valor proporcionado. Esta comprobación es preliminar: acepta sintácticamente el segundo 60 sin verificar si corresponde a un segundo intercalar real. La validación completa RFC 3339 y el límite futuro quedan pendientes de integración con el esquema y la validación del servidor. Las demás validaciones del servidor siguen siendo obligatorias.

Antes de habilitar envíos se debe acordar y probar el perfil temporal entre cliente y servidor: algunos analizadores Java restringen los desplazamientos a ±18 horas y las fracciones a nueve dígitos, mientras esta comprobación acepta el rango sintáctico y precisión de RFC 3339. No se deben transformar valores silenciosamente para resolver diferencias.

## Desarrollo local

El proyecto requiere npm y Node `^22.13.0`, `^24.0.0` o `>=26.0.0`. Estos rangos reflejan la intersección conservadora de las dependencias fijadas, incluidas las opcionales; se comprobó localmente con Node 22.17.1. Desde esta carpeta:

Para probar acceso, registro y renovación, levanta el stack desde la raíz con las instrucciones del [README principal](../README.md).

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run build
npm.cmd run dev
```

`test` ejecuta las pruebas con Vitest; `build` comprueba los tipos, compila el cliente y genera un service worker con los archivos del build versionados para abrir el shell sin red. `preview` sirve el build de producción localmente. En producción el navegador guarda aparte, en IndexedDB, la última lista general y el perfil por `(issuer, subject)`; la sesión offline dura hasta siete días desde una validación online. Al perder acceso en línea se ocultan acciones remotas y el usuario puede guardar un reporte en la cola local; solo se envía tras revalidar la cuenta y pulsar Enviar. Las respuestas ambiguas nunca se reintentan automáticamente. No se cachean rutas de API ni mosaicos del mapa. El servidor de desarrollo no instala el service worker y no prueba por sí solo esa apertura offline.

Las pruebas del adaptador usan `fake-indexeddb`, implementación en memoria para pruebas (Apache-2.0); no demuestran persistencia real, cuota, desalojo ni concurrencia en navegadores o Android. La clave por cuenta evita mezclar registros en las operaciones del adaptador, pero no protege frente a código malicioso del mismo origen ni sustituye autenticación y autorización.

El propietario `(issuer, subject)` lo proporciona el código que llama al adaptador: la clave compuesta filtra los registros, pero no es una frontera de seguridad contra XSS ni contra otro usuario o código con acceso a los datos del mismo origen. Antes de integrarlo se debe obtener esa identidad desde una sesión validada y aplicar la política de acceso en todas las rutas.

El adaptador conserva los estados aceptado, rechazado y pendiente; muestra pendientes al reiniciar. Los intentos `prepared` solo se pueden enviar con cuenta revalidada y una acción explícita. Los intentos `uncertain` se conservan para revisión y nunca se reintentan automáticamente. La acción manual permite borrar la copia local solo después de que la persona confirma haber encontrado la alerta; si no la encuentra, no hay una consulta al servidor para probar la ausencia de publicación y el intento permanece bloqueado. La ausencia de respuesta nunca se interpreta como prueba de que no se publicó.

Existe un adaptador experimental de Web Locks que calcula un nombre estable mediante SHA-256 de la identidad y el identificador de reporte, y solo ejecuta el trabajo con bloqueo exclusivo disponible. El hash es un identificador seudónimo, no una garantía de secreto. Si Web Locks o el cálculo del hash no están disponibles, no se ejecuta el trabajo. El coordinador mantiene ese bloqueo hasta registrar el resultado clasificado. La inserción del primer intento se realiza con una transacción que impide que dos pestañas creen simultáneamente pendientes para la misma cuenta. Los métodos del almacenamiento siguen siendo accesibles directamente, por lo que quedan pendientes la encapsulación de rutas y la verificación del protocolo completo. El bloqueo no permite inferir si el servidor guardó una alerta.

El coordinador relee el intento reclamado bajo el bloqueo y entrega al callback `work` solo una copia inmutable del cuerpo y la clave persistidos. Esto no comprueba la identidad del llamador ni obliga al callback a usar esos valores. El adaptador de sesión real y la validación integral aún no están implementados.

## Prueba local de dos pestañas

Con Google Chrome instalado, `npm.cmd run test:browser` inicia Vite en `127.0.0.1:4179` y abre Chrome en modo oculto mediante Playwright, con un contexto aislado del perfil del usuario. Usa datos sintéticos y no contacta servicios de TransporMap. La prueba comprueba el bloqueo entre dos pestañas y la recuperación explícita después de cerrar la que lo mantiene; no demuestra sincronización completa, cuota, persistencia tras reinicio ni comportamiento en Android. Requiere Playwright instalado desde el lockfile, no descarga navegadores y no se ejecuta aún en CI. Playwright advierte que la compatibilidad con navegadores instalados depende de sus versiones.

En Windows se observó que el cierre automático de Vite puede quedarse esperando. Como alternativa, ejecutar `npm.cmd run dev -- --host 127.0.0.1 --port 4179 --strictPort` en una terminal, y en otra `$env:PLAYWRIGHT_REUSE_SERVER='1'; npm.cmd run test:browser`. La reutilización es optativa; confirma que el servidor de ese puerto pertenece a este proyecto y deténlo al terminar.
