# TransporMap

TransporMap es la refactorización del proyecto Java de escritorio original para explorar reportes comunitarios sobre vías en Colombia. La nueva solución usa una PWA para conductores y una API Java con Spring Boot. El producto está en desarrollo local; **no es un servicio oficial de tránsito ni está desplegado**.

> **H1 verificado en local.** Compose levanta React, Spring Boot y PostgreSQL/PostGIS. Flyway prepara el esquema y el seeder carga datos sintéticos. La suite de Chrome contra el stack real comprueba registro, acceso por rol, renovación al recargar y cierre de sesión entre pestañas.

## Capacidades actuales

- React y TypeScript con temas claro y oscuro, mapa con filtros por tipo, severidad y vigencia, búsquedas por cercanía y corredor A–B, detalle por pin, feed y perfil. El detalle conserva el foco cuando la consulta del mapa se actualiza.
- PostGIS consulta un radio de 20 km por defecto para cercanía y hasta 1 km a cada lado del segmento A–B para corredor. El corredor representa la distancia al segmento entre los puntos elegidos. El mapa cuenta los resultados dentro de la vista y el feed cuenta toda la búsqueda.
- Publicación con pin, referencia opcional y foto. Las confirmaciones comunitarias actualizan la tarjeta. Los resultados aparecen en avisos que se pueden cerrar y que hacen pausa al enfocarlos o al pasar el ratón.
- «Mis reportes» consulta el historial de la cuenta en PostgreSQL, incluidas alertas activas, vencidas y cerradas. Se pagina por fecha de recepción e identificador y funciona de forma independiente de los filtros del feed.
- El autor puede cerrar una alerta desde «Mis reportes» y un administrador puede hacerlo desde el detalle del mapa. Spring registra la caducidad en una tarea programada. El perfil cuenta las alertas propias visibles con al menos una confirmación de vigencia de otra cuenta.
- Las sesiones conectadas reciben una señal SSE cuando Spring confirma una nueva publicación. Cada sesión consulta el mapa o feed con sus propios filtros y vuelve a consultar al reconectarse. La señal no contiene datos de la alerta y usa el JWT de acceso en la cabecera `Authorization`.
- Panel ADMIN con cola de reportes, alertas ocultas, cuentas suspendidas e historial. La búsqueda y los indicadores consultan PostgreSQL. Ocultar retira la alerta de la vista del transportista. Suspender impide el acceso y revoca las sesiones de la cuenta. Una reversión agrega una decisión enlazada al historial.
- Spring Boot con seguridad propia, JWT de acceso y refresh rotatorio. PostgreSQL/PostGIS, Flyway y persistencia JPA para cuentas y alertas.
- PWA instalable: permite consultar las últimas alertas guardadas sin conexión e indica su antigüedad. Los reportes offline conservan la hora de observación y se envían automáticamente con una clave de idempotencia. Las fotos requieren conexión; al cerrar sesión se avisa antes de eliminar pendientes del dispositivo.

## Arquitectura y documentación

- [Requisitos aprobados](docs/01-requisitos.md)
- [Stack y arquitectura](docs/02-stack-y-arquitectura.md)
- [Roadmap y backlog](docs/03-plan-y-roadmap.md)
- [Plan y resultados de pruebas](docs/04-plan-pruebas.md)
- [Arquitectura de frontend](docs/05-arquitectura-detallada-frontend.md)
- [Arquitectura de backend](docs/06-arquitectura-detallada-backend.md)
- [Plan integral de desarrollo](docs/07-plan-integral-desarrollo.md)
- [Sitemap y pantallas de la demo](docs/08-sitemap-demo.md)
- [Capturas de portafolio](docs/portfolio/README.md)
- [Contrato OpenAPI preliminar](docs/api/openapi-propuesta.yaml)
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

Para recorrer la demo, inicia sesión como transportista, abre el título de un pin en **Mapa** y publica una alerta con una referencia del lugar. En **Alertas**, confirma una publicación de otra cuenta. Para revisar reportes e historial, entra con la cuenta de moderación.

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
- Quedan pendientes la publicación autorizada de la demo y la generación del contrato OpenAPI desde el código. El contrato enlazado arriba es el borrador versionado.
- La opción evaluada el 26 de noviembre de 2026 es un contenedor Docker en Render Free que sirva React y Spring Boot bajo el mismo origen, con PostgreSQL/PostGIS en Neon Free. Antes de publicar se deben comprobar la memoria con 512 MB, el arranque, Flyway, las cookies sobre HTTPS y la persistencia de fotos. [Render Free](https://render.com/docs/free) · [Límites de Neon](https://neon.com/pricing) · [PostGIS en Neon](https://neon.com/docs/extensions/postgis)

### Ensayo local con un solo origen y 512 MiB

El Dockerfile de raíz compila React y empaqueta sus archivos dentro del JAR. Spring Boot sirve la interfaz, el service worker y `/v1` en el puerto indicado por `PORT`. La configuración de ensayo usa PostgreSQL/PostGIS en un proyecto Compose separado y publica la demo en `localhost:18080`.

```powershell
docker build -t transpormap-local-512-check .
docker compose --env-file .env -p transpormap512 -f compose.512mb.yaml up -d --wait
Invoke-RestMethod http://localhost:18080/v1/health
docker stats --no-stream transpormap512-backend-1
docker compose --env-file .env -p transpormap512 -f compose.512mb.yaml logs backend
```

En el ensayo local, Spring Boot registr? 24,255 s de arranque y Docker midi? 278,6 MiB en reposo de los 512 MiB disponibles. La base corr?a en un contenedor separado. Estas cifras no incluyen la espera del proveedor al reactivar una instancia suspendida.

Las nuevas fotos se guardan en PostgreSQL. El seeder repone el contenido de las fotos sintéticas ya registradas y conserva sus identificadores. El volumen anterior permite seguir leyendo fotos locales heredadas. Para mover esas fotos al entorno público hace falta copiar sus datos o usar una base inicial limpia con el seeder.

La pantalla de espera comprueba `/v1/health` antes de restaurar la sesión. Si el proveedor aún no ha entregado el HTML después de una visita en frío, la pantalla de arranque del proveedor se muestra primero.

## CI

Para que Playwright cree sus datos en un volumen separado de la demo habitual, ejecuta estos comandos desde la raíz con el mismo `.env` local.

```powershell
docker compose -p transpormape2e -f compose.yaml -f compose.e2e.yaml up --build -d --wait
Push-Location frontend
$env:TRANSPORMAP_LIVE_ORIGIN = 'http://localhost:5180'
npm.cmd run test:browser:live
Pop-Location
```

GitHub Actions en `.github/workflows/ci.yml` está configurado para ejecutar pruebas unitarias, pruebas de interfaz en Chrome, compilación del cliente y verificación de Spring Boot con Testcontainers/PostGIS. El recorrido real contra Compose se ejecuta localmente con `npm.cmd run test:browser:live` y queda pendiente de incorporar al workflow.

## Historia del proyecto

TransporMap comenzó como una aplicación Java de escritorio con Swing, Ant y Oracle. Esta versión conserva la idea de alertas comunitarias para transportistas y la transforma en una aplicación web con Spring Boot, React y PostgreSQL/PostGIS. El proyecto original permanece disponible en el historial de Git.
