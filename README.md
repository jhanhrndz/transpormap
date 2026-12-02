# TransporMap

TransporMap es la refactorización del proyecto Java de escritorio original para explorar reportes comunitarios sobre vías en Colombia. La nueva solución usa una PWA para conductores y una API Java con Spring Boot. El producto está en desarrollo local; **no es un servicio oficial de tránsito ni está desplegado**.

![Mapa de alertas en escritorio, tema claro](docs/portfolio/capturas/mapa-escritorio-claro.png)

[Mapa de escritorio oscuro](docs/portfolio/capturas/mapa-escritorio-oscuro.png) · [Mapa móvil claro](docs/portfolio/capturas/mapa-movil-claro.png) · [Mapa móvil oscuro](docs/portfolio/capturas/mapa-movil-oscuro.png) · [Moderación en escritorio](docs/portfolio/capturas/moderacion-escritorio-oscuro.png)

> **Verificación local.** Compose levanta React, Spring Boot y PostgreSQL/PostGIS. Flyway prepara el esquema y el seeder carga datos sintéticos. Los recorridos de Chrome contra el stack real cubren acceso, publicación, mapa, moderación, tiempo real y el flujo offline. El CI de estos cambios se ejecutará cuando el propietario publique la rama.

## Capacidades actuales

- React y TypeScript con temas claro y oscuro, mapa con filtros por tipo, severidad y vigencia, búsquedas por cercanía y corredor A–B, detalle por pin, feed y perfil. El detalle conserva el foco cuando la consulta del mapa se actualiza.
- PostGIS consulta un radio de 20 km por defecto para cercanía y hasta 1 km a cada lado del segmento A–B para corredor. El corredor representa la distancia al segmento entre los puntos elegidos. El mapa cuenta los resultados dentro de la vista y el feed cuenta toda la búsqueda.
- Publicación con pin, referencia opcional y foto. Las confirmaciones comunitarias actualizan la tarjeta. Los resultados aparecen en avisos que se pueden cerrar y que hacen pausa al enfocarlos o al pasar el ratón.
- «Mis reportes» consulta el historial de la cuenta en PostgreSQL, incluidas alertas activas, vencidas y cerradas. Se pagina por fecha de recepción e identificador y funciona de forma independiente de los filtros del feed.
- El autor puede cerrar una alerta desde «Mis reportes» y un administrador puede hacerlo desde el detalle del mapa. Spring registra la caducidad en una tarea programada. El perfil cuenta las alertas propias visibles con al menos una confirmación de vigencia de otra cuenta.
- Las sesiones conectadas reciben una señal SSE cuando Spring confirma una nueva publicación. Cada sesión consulta el mapa o feed con sus propios filtros y vuelve a consultar al reconectarse. La señal no contiene datos de la alerta y usa el JWT de acceso en la cabecera `Authorization`.
- Panel ADMIN con cola de reportes, alertas ocultas, cuentas suspendidas e historial. La búsqueda y los indicadores consultan PostgreSQL. Ocultar retira la alerta de la vista del transportista. Suspender impide el acceso y revoca las sesiones de la cuenta. Una reversión agrega una decisión enlazada al historial.
- Spring Boot con seguridad propia, JWT de acceso y refresh rotatorio. PostgreSQL/PostGIS, Flyway y persistencia JPA para cuentas y alertas.
- PWA instalable: consulta las últimas alertas guardadas sin conexión e indica su antigüedad. Los reportes creados offline conservan su hora de observación y se envían automáticamente al recuperar la conexión, con una clave de idempotencia. Las fotos requieren conexión. Al cerrar la sesión se avisa antes de eliminar los reportes pendientes del dispositivo.
- El indicador de la barra combina el estado del navegador con comprobaciones periódicas de `/v1/health`: muestra si el servidor responde y cuántos reportes esperan envío. Un resultado negativo también puede indicar que el servidor está temporalmente fuera de servicio. El mapa permite zoom con rueda o gesto táctil.

## Arquitectura y documentación

```mermaid
flowchart LR
    C[React · PWA] -->|Mismo origen /v1| B[Spring Boot · Security · API]
    B -->|JPA y consultas PostGIS| D[(PostgreSQL / PostGIS)]
    B -->|SSE autenticado| C
    B -->|Migraciones| F[Flyway]
    F --> D
```

Flyway aplica migraciones sobre la misma base PostgreSQL/PostGIS; el cliente conserva el shell y las últimas alertas consultadas para la lectura offline.

- [Requisitos aprobados](docs/01-requisitos.md)
- [Stack y arquitectura](docs/02-stack-y-arquitectura.md)
- [Roadmap y backlog](docs/03-plan-y-roadmap.md)
- [Plan y resultados de pruebas](docs/04-plan-pruebas.md)
- [Arquitectura de frontend](docs/05-arquitectura-detallada-frontend.md)
- [Arquitectura de backend](docs/06-arquitectura-detallada-backend.md)
- [Plan integral de desarrollo](docs/07-plan-integral-desarrollo.md)
- [Sitemap y pantallas de la demo](docs/08-sitemap-demo.md)
- [Capturas de portafolio](docs/portfolio/README.md)
- OpenAPI generado por Spring: `http://localhost:5173/v3/api-docs` y Swagger UI en `http://localhost:5173/swagger-ui/index.html`.
- [Decisiones de arquitectura](docs/adr/README.md)
- [Changelog](CHANGELOG.md)

## Requisitos locales

- Node.js `^22.13.0`, `^24.0.0` o `>=26.0.0`.
- Java 25 para el backend.
- Chrome instalado para ejecutar las pruebas Playwright en Windows; Playwright instala Chrome al preparar CI.
- Docker con daemon disponible para ejecutar la suite completa PostGIS en Testcontainers, o PostgreSQL/PostGIS nativo en Windows para la prueba integrada de H6. La opción nativa no requiere cambios en BIOS/UEFI.

## Ejecutar el stack local

Desde la raíz, con Docker Desktop en ejecución, copia `.env.example` a `.env` **solo la primera vez**. En `.env`, asigna a `POSTGRES_PASSWORD` una contraseña local aleatoria. Conserva ese archivo entre arranques. El ejemplo no contiene la clave de la base.

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
# Edita POSTGRES_PASSWORD en .env antes de continuar.
if (-not (Select-String .env '^TRANSPORMAP_AUTH_SIGNING_JWK=.+$' -Quiet)) {
    $jwk = 'const c = require("node:crypto"); const k = c.generateKeyPairSync("rsa", {modulusLength: 2048}); console.log(JSON.stringify({...k.privateKey.export({format:"jwk"}), kid:"local-1", alg:"RS256", use:"sig"}));' | node -
    if ($LASTEXITCODE -ne 0 -or -not $jwk) { throw "No se pudo generar la clave local de firma." }
    Add-Content .env ([Environment]::NewLine + "TRANSPORMAP_AUTH_SIGNING_JWK='" + $jwk + "'")
}
docker compose up --build
```

Abre React en `http://localhost:5173`. La petición a `http://localhost:5173/v1/health` pasa por el servidor del frontend y llega a Spring Boot. PostgreSQL escucha en el puerto **5433** de la interfaz local del equipo y en el 5432 dentro de la red de Compose. Para detener los servicios usa `docker compose down`; el volumen conserva los datos. La opción `-v` elimina el volumen.

### Cuentas sintéticas para el recorrido

| Perfil | Correo de la demo | Contraseña pública de la demo |
|---|---|---|
| Transportista | `transportista@demo.invalid` | `RutaDemo-2026!` |
| Moderador | `moderador@demo.invalid` | `RutaDemo-2026!` |
| Reclutador (permisos de transportista) | `reclutador@demo.invalid` | `RutaDemo-2026!` |

Estas cuentas y las alertas existen en PostgreSQL. Puedes ingresar con cualquiera de las cuentas desde la pantalla de acceso. Las contraseñas de esta tabla son públicas y exclusivas de los personajes sintéticos. La credencial de PostgreSQL se configura por separado en el entorno.

Al publicar, el servidor comprueba el punto contra el polígono terrestre de Colombia de Natural Earth Admin 0, versión 5.1.2 y escala 1:10 millones. La demo usa esta representación cartográfica de dominio público, con precisión aproximada junto a las fronteras y costas. [Datos Admin 0](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/) · [Términos de Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/)

Con Compose en ejecución, desde `frontend` puedes comprobar los recorridos reales de acceso, publicación y moderación con `npm.cmd ci` y `npm.cmd run test:browser:live -- --trace on`. La suite usa Chrome y apunta a `http://localhost:5173` de forma predeterminada.

El [guion de cinco minutos](docs/portfolio/guion-demo.md) recorre acceso, mapa, publicación, confirmaciones, tiempo real y moderación.

Las decisiones de moderación se conservan en PostgreSQL con su motivo, cuenta responsable y fecha para consultar el historial.

E2 habilita las rutas de sesión en la API. Cerrar sesión revoca la familia de refresh y borra su cookie. Un JWT de acceso ya emitido puede seguir válido hasta cinco minutos. Se eligió esa ventana para validar los JWT sin una consulta de sesión por petición. La revocación inmediata requeriría una lectura en base o caché por petición protegida y añadiría latencia y una dependencia de disponibilidad. La cookie usa `Secure` por defecto. Mantén `TRANSPORMAP_AUTH_COOKIE_SECURE=true` al publicar por HTTPS. [ADR de sesión propia](docs/adr/009-sesion-propia.md)

Para rotar la clave, configura un nuevo JWK privado en `TRANSPORMAP_AUTH_SIGNING_JWK` y su identificador coincidente en `TRANSPORMAP_AUTH_ACTIVE_KID`. Incluye la clave **pública** saliente en `TRANSPORMAP_AUTH_VERIFICATION_JWKS` como un conjunto JWKS. Retírala cuando hayan vencido los últimos JWT firmados con ella. Conserva el JWK privado fuera del repositorio.

### Probar la sesión de E2 con PowerShell y curl

Con los tres servicios en ejecución, abre otra terminal. Usa literalmente `localhost` para que curl acepte la cookie segura en el entorno local.

```powershell
$base = 'http://localhost:5173/v1'
$jar = Join-Path ([IO.Path]::GetTempPath()) ("transpormap-" + [guid]::NewGuid() + ".cookies")
$copia = "$jar.anterior"
$csrf = curl.exe -fsS -c $jar "$base/auth/csrf" | ConvertFrom-Json
$cabecera = "$($csrf.headerName): $($csrf.token)"

# Login, luego consulta el perfil con el JWT emitido.
$sesion = '{"email":"transportista@demo.invalid","password":"RutaDemo-2026!"}' |
    curl.exe -fsS -b $jar -c $jar -H $cabecera -H 'Content-Type: application/json' --data-binary '@-' "$base/auth/login" |
    ConvertFrom-Json
$sesion | Select-Object tokenType, expiresIn
curl.exe -fsS -H "Authorization: Bearer $($sesion.accessToken)" "$base/me"

# Renueva usando la cookie. Guarda una copia privada para comprobar la revocación al salir.
$renovada = curl.exe -fsS -b $jar -c $jar -H $cabecera -X POST "$base/auth/session/refresh" | ConvertFrom-Json
$renovada | Select-Object tokenType, expiresIn
Copy-Item -LiteralPath $jar -Destination $copia

# Cierra sesión y vuelve a intentar la renovación con la cookie que era válida.
curl.exe -sS -b $jar -c $jar -H $cabecera -X POST -w '%{http_code}\n' "$base/auth/session/logout"
curl.exe -sS -b $copia -H $cabecera -X POST -w '\n%{http_code}\n' "$base/auth/session/refresh"
Remove-Item -LiteralPath $jar,$copia
```

Login y renovación devuelven `Bearer` y `expiresIn: 300`. El perfil devuelve el alias y rol `user`. Logout devuelve `204` y el último intento devuelve `401` con «Inicia sesión de nuevo».

Para verificar la persistencia desde una segunda terminal con los valores predeterminados, ejecuta la consulta antes y después de recrear los contenedores. Un volumen nuevo incluye seis perfiles sintéticos, tres de ellos con credenciales, y 36 alertas de corredores colombianos. Dieciocho alertas tienen imágenes sintéticas: tres imágenes preexistentes del proyecto y siete generadas con OpenAI para esta demo. Algunas se reutilizan como ilustraciones de incidentes similares y no representan los lugares o hechos descritos. La huella incluye las fechas e identificadores de cada alerta.

Las imágenes nuevas se incluyen como recursos de la demo bajo los términos de generación de OpenAI, que asignan al usuario los derechos de OpenAI sobre el resultado en la medida que permita la ley. Se generaron sin fotografías de stock ni materiales de terceros. El repositorio conserva las tres ilustraciones previas con su origen sintético documentado. [Términos de OpenAI](https://openai.com/policies/terms-of-use/)

```powershell
$consulta = "SELECT (SELECT count(*) FROM transpormap_private.tm_account) AS cuentas, (SELECT count(*) FROM transpormap_private.tm_local_credential) AS credenciales, count(*) AS alertas, md5(string_agg(to_jsonb(a)::text, ',' ORDER BY a.id)) AS huella FROM transpormap_private.tm_alert a"
docker compose exec -T db psql -U transpormap -d transpormap -c $consulta
docker compose up -d --force-recreate --wait
docker compose exec -T db psql -U transpormap -d transpormap -c $consulta
Invoke-RestMethod http://localhost:5173/v1/health
```

## Backend y pruebas PostGIS

Desde PowerShell:

```powershell
Set-Location backend
.\mvnw.cmd verify -q
.\mvnw.cmd verify -Ppostgis-it -q
```

El primer comando ejecuta verificaciones que prescinden del contenedor. El perfil `postgis-it` usa Testcontainers y requiere Docker funcionando. Compose configura la conexión a PostgreSQL y la API usa el JWK privado generado para el entorno local. El navegador usa el mismo origen de React para las rutas `/v1`.

Para repetir las integraciones JPA de moderación con una instancia local de PostgreSQL/PostGIS, crea una base de pruebas vacía llamada `transpormap_test`. Configura `TRANSPORMAP_TEST_POSTGIS_URL` (`jdbc:postgresql://localhost:5432/transpormap_test`), `TRANSPORMAP_TEST_POSTGIS_USER` y `TRANSPORMAP_TEST_POSTGIS_PASSWORD` en PowerShell y ejecuta `.\mvnw.cmd verify -Ppostgis-native-it`. El perfil exige esa base en loopback y reinicializa su esquema privado e historial de Flyway antes de cada caso. El perfil `postgis-it` ejecuta la suite completa con Testcontainers.

## Estado de seguridad y operación

- La API exige cuenta y valida los permisos en el servidor. El mapa usa teselas de OpenStreetMap y conserva un contorno local si las teselas fallan.
- La publicación de la demo requiere autorización. El contrato OpenAPI se genera desde los controladores de Spring; la definición publicada debe revisarse junto con las pruebas de contrato.
- La opción evaluada para la demo es un contenedor Docker en Render Free que sirva React y Spring Boot bajo el mismo origen, con PostgreSQL/PostGIS en Neon Free. Render indica que suspende el servicio tras 15 minutos sin tráfico y que reactivarlo tarda aproximadamente un minuto; consulta sus límites y posibles cargos antes de crear la cuenta. Neon anuncia 100 CU-h mensuales y 1 GB por proyecto en su plan Free. La conexión real, Flyway, PostGIS y las cookies HTTPS siguen pendientes de probar con cuentas autorizadas. [Render Free](https://render.com/docs/free) · [Límites de Neon](https://neon.com/pricing) · [PostGIS en Neon](https://neon.com/docs/extensions/postgis)

### Ensayo local con un solo origen y 512 MiB

El Dockerfile de raíz compila React y empaqueta sus archivos dentro del JAR. Spring Boot sirve la interfaz, el service worker y `/v1` en el puerto indicado por `PORT`. La configuración de ensayo usa PostgreSQL/PostGIS en un proyecto Compose separado y publica la demo en `localhost:18080`.

```powershell
docker build -t transpormap-local-512-check .
docker compose --env-file .env -p transpormap512 -f compose.512mb.yaml up -d --wait
Invoke-RestMethod http://localhost:18080/v1/health
docker stats --no-stream transpormap512-backend-1
docker compose --env-file .env -p transpormap512 -f compose.512mb.yaml logs backend
```

En el último ensayo local con la imagen del Dockerfile de raíz, Spring Boot registró 24,148 s de arranque y Docker midió 302,1 MiB en reposo de los 512 MiB disponibles. PostgreSQL/PostGIS corría en un contenedor separado. Estas cifras no incluyen la espera del proveedor al reactivar una instancia suspendida ni prueban una carga sostenida.

Las nuevas fotos se guardan en PostgreSQL. El seeder repone el contenido de las fotos sintéticas ya registradas y conserva sus identificadores. El volumen anterior permite seguir leyendo fotos locales heredadas. Para mover esas fotos al entorno público hace falta copiar sus datos o usar una base inicial limpia con el seeder.

La pantalla de espera comprueba `/v1/health` antes de restaurar la sesión. Si el proveedor aún no ha entregado el HTML después de una visita en frío, la pantalla de arranque del proveedor se muestra primero.

### Preparar la publicación de la demo

La publicación requiere que el propietario cree y configure las cuentas. Estos pasos no se han ejecutado ni verificado con proveedores reales:

1. Una vez que el código de entrega esté en GitHub, crea un proyecto gratuito en Neon y una base dedicada exclusivamente a datos sintéticos. Habilita PostGIS siguiendo la documentación del proveedor.
2. Copia los datos de conexión a un lugar privado. Configura `TRANSPORMAP_DB_URL` como `jdbc:postgresql://HOST/BASE?sslmode=verify-full`, sustituyendo `HOST` y `BASE`; configura por separado `TRANSPORMAP_DB_USER` y `TRANSPORMAP_DB_PASSWORD`. No incluyas usuario ni contraseña en la URL JDBC. La JVM debe confiar en el certificado del proveedor.
3. Crea en Render un servicio Docker gratuito vinculado al repositorio y selecciona el `Dockerfile` de la raíz. El frontend y la API se sirven desde el mismo origen. Mantén el despliegue automático deshabilitado hasta haber revisado las variables y los límites del proveedor.
4. Configura las variables de `render.yaml`, en particular `TRANSPORMAP_AUTH_SIGNING_JWK` con una clave privada RSA nueva, `TRANSPORMAP_AUTH_ACTIVE_KID` con su identificador, `TRANSPORMAP_AUTH_COOKIE_SECURE=true` y `TRANSPORMAP_API_ALLOWED_ORIGINS` con el origen HTTPS final, sin barra al final. Genera el JWK con el comando local descrito arriba y nunca lo publiques en Git.
5. Autoriza el primer despliegue desde Render. Comprueba el arranque, las migraciones, el acceso a PostGIS, `/v1/health`, Swagger y el recorrido de las cuentas sintéticas. Si falla TLS o faltan permisos para extensiones, revisa los registros sin compartir claves ni datos de conexión.
6. Revisa los contadores de uso y posibles cargos en ambos proveedores. Las cuentas de demostración tienen contraseñas públicas y pueden modificar datos compartidos; no habilites un enlace abierto hasta acordar y probar el reinicio o la restricción de esos datos.

El reinicio sintético está **desactivado por defecto**. Para evaluarlo, usa exclusivamente una base nueva y dedicada cuyo nombre siga `transpormap_demo_<sufijo>`, con minúsculas, números o guiones bajos en el sufijo. Tras el primer arranque con Flyway, crea en esa base la tabla `transpormap_private.tm_demo_reset_guard` con una columna `marker text PRIMARY KEY` e inserta un marcador privado aleatorio de 16 a 128 caracteres. Configura en el servicio `TRANSPORMAP_DEMO_RESET_ENABLED=true`, `TRANSPORMAP_DEMO_RESET_DATABASE` con el nombre exacto y `TRANSPORMAP_DEMO_RESET_MARKER` con el mismo marcador. La tarea se ejecuta al inicio y después cada 24 horas; si no coinciden la base y el marcador, se rechaza. No actives estas variables sobre la base local ni una base con datos que quieras conservar.

El reinicio oculta publicaciones que no son del catálogo inicial, restablece los ejemplos y conserva las filas y claves de idempotencia. Un reintento de un reporte ya ocultado recibe un conflicto y permanece como rechazado, sin crear un duplicado. Los votos sobre ejemplos, los reportes de abuso, el historial, las filas y las fotos se conservan: los indicadores pueden seguir reflejando actividad anterior y el almacenamiento puede crecer. El reinicio no es una limpieza completa de la base. Al reanudarse un servicio suspendido, la tarea vuelve a ejecutarse tras el arranque. La operación y la configuración real en Neon deben probarse antes de habilitar la demo pública.

## CI

Para que Playwright cree sus datos en un volumen separado de la demo habitual, ejecuta estos comandos desde la raíz con el mismo `.env` local.

```powershell
docker compose -p transpormape2e -f compose.yaml -f compose.e2e.yaml up --build -d --wait
Push-Location frontend
$env:TRANSPORMAP_LIVE_ORIGIN = 'http://localhost:5180'
npm.cmd run test:browser:live
Pop-Location
```

GitHub Actions en `.github/workflows/ci.yml` está configurado para ejecutar pruebas unitarias, pruebas de interfaz en Chrome, compilación del cliente, verificación de Spring Boot con Testcontainers/PostGIS y recorridos contra Compose. La ejecución remota de esta versión aún no está verificada: no se ha hecho push.

## Historia del proyecto

TransporMap comenzó como una aplicación Java de escritorio con Swing, Ant y Oracle. Esta versión conserva la idea de alertas comunitarias para transportistas y la transforma en una aplicación web con Spring Boot, React y PostgreSQL/PostGIS. El proyecto original permanece disponible en el historial de Git.

## Ideas aparcadas

Notificaciones push, fotos en la cola offline, navegación de rutas turn-by-turn y funciones para una operación con usuarios reales quedan fuera de esta demo de portafolio.
