# TransporMap

![Java 25](https://img.shields.io/badge/Java-25-ED8B00?logo=openjdk&logoColor=white)
![Spring Boot 4.1.2](https://img.shields.io/badge/Spring_Boot-4.1.2-6DB33F?logo=springboot&logoColor=white)
![PostgreSQL y PostGIS](https://img.shields.io/badge/PostgreSQL-PostGIS-4169E1?logo=postgresql&logoColor=white)
![React](https://img.shields.io/badge/React-TypeScript-087EA4?logo=react&logoColor=white)
[![Integración continua](https://github.com/jhanhrndz/transpormap/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/jhanhrndz/transpormap/actions/workflows/ci.yml)

TransporMap es una aplicación web de portafolio para compartir alertas sobre el estado de las vías en Colombia. Permite consultar un mapa, reportar novedades y participar en su confirmación y moderación.

El proyecto parte de una aplicación de escritorio Java y la reconstruye como una PWA con **React y TypeScript**, respaldada por una API propia en **Spring Boot** y una base **PostgreSQL con PostGIS**.

[Probar la aplicación](https://transpormap.onrender.com/) · [Ver el video de demostración](https://youtu.be/OAO30DiGrBQ) · [Explorar la API](https://transpormap.onrender.com/swagger-ui/index.html)

> La demo utiliza datos y cuentas sintéticos. No es una fuente oficial de información vial. Puede tardar en iniciar después de un período de inactividad.

![Mapa de alertas de TransporMap en escritorio](docs/portfolio/capturas/mapa-escritorio-claro.png)

[Ver modo oscuro](docs/portfolio/capturas/mapa-escritorio-oscuro.png) · [Ver en móvil](docs/portfolio/capturas/mapa-movil-claro.png) · [Ver moderación](docs/portfolio/capturas/moderacion-escritorio-oscuro.png)

## Recorrido de la demo

1. Registra una cuenta de transportista y abre una alerta desde el mapa. Filtra por tipo, severidad o vigencia.
2. Busca alertas cercanas o selecciona dos puntos para consultar un corredor vial.
3. Publica una alerta con ubicación y referencia; puedes adjuntar una foto. Consulta su estado en **Mis reportes**.
4. Desde otra sesión, confirma una alerta y observa cómo llegan nuevas publicaciones sin recargar.
5. Con una cuenta de moderador, revisa reportes, registra decisiones y consulta su historial. El video muestra este recorrido.

El [guion de cinco minutos](docs/portfolio/guion-demo.md) contiene el recorrido completo.

## Qué hace el backend

- **Autenticación y permisos:** Spring Security gestiona registro y acceso, contraseñas con Argon2, JWT de corta duración y renovación de sesión. Las acciones de moderación requieren permisos de administrador.
- **Consultas geoespaciales:** PostgreSQL/PostGIS busca alertas por cercanía, zona visible y corredor entre dos puntos. Los filtros y la paginación se resuelven en el servidor.
- **Reglas de negocio:** las alertas admiten confirmaciones comunitarias, cierre y expiración programada. La moderación conserva decisiones, motivos y reversiones en un historial.
- **Tiempo real:** el backend envía eventos SSE a las sesiones conectadas cuando se publican nuevas alertas.
- **Persistencia y protección:** Spring Data JPA gestiona la información; Flyway prepara el esquema. La API valida entradas, limita operaciones y devuelve errores estructurados.
- **Disponibilidad sin conexión:** la PWA conserva las últimas alertas consultadas y permite guardar reportes pendientes para enviarlos al recuperar la conexión. Las fotos requieren conexión.

## Arquitectura

```mermaid
flowchart LR
    U[Transportista o moderador] --> C[React · TypeScript · PWA]
    C -->|API REST /v1| B[Spring Boot · Security]
    B -->|Eventos SSE| C
    B -->|JPA y consultas espaciales| D[(PostgreSQL · PostGIS)]
    F[Flyway] -->|Migraciones| D
    B --> F
```

La demo desplegada sirve el cliente y la API desde un contenedor en Render; Neon aloja PostgreSQL/PostGIS. Las fotos nuevas se guardan en la base de datos. El mapa utiliza Leaflet y mosaicos de OpenStreetMap.

| Componente | Código |
| --- | --- |
| API y consultas PostGIS | [Alertas y persistencia](backend/src/main/java/com/jhandev/transpormap/alert) |
| Autenticación y sesiones | [Identidad y seguridad](backend/src/main/java/com/jhandev/transpormap/identity) |
| Moderación y auditoría | [Módulo de moderación](backend/src/main/java/com/jhandev/transpormap/moderation) |
| Esquema de base de datos | [Migraciones Flyway](backend/src/main/resources/db/migration) |
| Cliente web | [Frontend](frontend/src) |
| Pruebas | [Backend](backend/src/test) · [Recorridos con navegador](frontend/e2e) |

## Ejecutar en local

Necesitas Docker con Compose y Node.js para generar una clave local de firma. Los comandos siguientes son para PowerShell, desde la raíz del repositorio:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
# Edita .env y asigna una contraseña a POSTGRES_PASSWORD.
if (-not (Select-String .env '^TRANSPORMAP_AUTH_SIGNING_JWK=.+$' -Quiet)) {
    $jwk = 'const c = require("node:crypto"); const k = c.generateKeyPairSync("rsa", {modulusLength: 2048}); console.log(JSON.stringify({...k.privateKey.export({format:"jwk"}), kid:"local-1", alg:"RS256", use:"sig"}));' | node -
    if ($LASTEXITCODE -ne 0 -or -not $jwk) { throw "No se pudo generar la clave local de firma." }
    Add-Content .env ([Environment]::NewLine + "TRANSPORMAP_AUTH_SIGNING_JWK='" + $jwk + "'")
}
docker compose up --build
```

Abre [localhost:5173](http://localhost:5173). Compose inicia PostgreSQL/PostGIS, aplica las migraciones y carga datos sintéticos. Para detenerlo, ejecuta `docker compose down`; los datos permanecen en el volumen.

La documentación interactiva de la API está disponible en [Swagger UI](http://localhost:5173/swagger-ui/index.html) y el estado del backend en [v1/health](http://localhost:5173/v1/health). Mantén `.env` y las claves fuera del repositorio.

## Pruebas

El backend usa Maven y Java 25; el perfil de integración necesita Docker para levantar PostgreSQL/PostGIS con Testcontainers:

```powershell
cd backend
.\mvnw.cmd verify -Ppostgis-it
```

Para comprobar el frontend con Node.js y npm:

```powershell
cd frontend
npm.cmd ci
npm.cmd test
npm.cmd run build
```

GitHub Actions ejecuta las verificaciones del backend, el frontend y los recorridos de navegador contra un stack real. El proyecto también incluye pruebas de seguridad y de contrato de API.

## Más información

- [Capturas de la aplicación](docs/portfolio/README.md)
- [Decisión sobre la sesión propia](docs/adr/009-sesion-propia.md)
- [Historial de cambios](CHANGELOG.md)

Las imágenes de ejemplo son sintéticas y no representan los lugares o incidentes descritos. Las alertas comunitarias tampoco verifican el estado real de una vía.
