# AGENTS.md | TransporMap

Este archivo es la fuente de verdad sobre **para qué existe el proyecto** y **qué NO hacer**. Léelo al inicio de cada sesión y úsalo para decidir qué trabajo tiene sentido.

## 1. Norte (no negociable)

TransporMap es una **pieza de portafolio** de JhanDev para mostrar a reclutadores y líderes técnicos, sobre todo, **dominio profesional de Spring Boot**, acompañado de un **frontend visualmente excelente**.

- **Nunca** tendrá producción ni usuarios reales. Solo una demo desplegada (gratis) con datos sintéticos.
- Aun así, todo debe estar hecho **como si fuera de producción**: buenas prácticas, pruebas, seguridad, documentación justa.
- La demo debe poder **recorrerse en 5 minutos** y que cada acción visible en la interfaz sea trabajo real del backend.

### Filtro de decisión
Antes de cualquier tarea pregunta: **¿esto hace más visible el trabajo de Spring Boot, o mejora lo que ve y siente el usuario en el frontend?** Si no, no se hace (o se propone y se espera aprobación).

## 2. Qué debe lucir el backend (Spring Boot)

Esta es la vitrina. Cada punto debe existir de verdad, con pruebas, y poder señalarse en el repo y en la demo:

- **Spring Security propio (decidido, sustituye a Supabase Auth):** registro, login, JWT de acceso + refresh, hash de contraseñas, roles (transportista, moderador), autorización por método. Sin delegar la autenticación a un servicio externo.
- **Spring Data JPA + PostGIS (Hibernate Spatial), con Docker Compose para levantar todo con un comando (decidido):** consultas geoespaciales reales (alertas cercanas, corredor entre dos puntos) con Flyway.
- **API REST bien diseñada:** DTOs, Bean Validation, paginación y filtros, manejo global de errores con `ProblemDetail`, versionado, OpenAPI/Swagger UI publicado.
- **Tiempo real:** nuevas alertas llegan a otras sesiones conectadas (SSE o WebSocket).
- **Reglas de negocio con valor:** confirmación comunitaria, expiración automática de alertas (tareas programadas), reputación, moderación con historial y auditoría.
- **Protección:** rate limiting, validación estricta, CORS correcto, secretos fuera del repo.
- **Observabilidad:** Actuator, health checks, métricas, logs estructurados.
- **Pruebas:** unitarias, de integración con Testcontainers (PostgreSQL/PostGIS real), pruebas de seguridad y de contrato. Cobertura medida en CI.
- **Offline mínimo (hito tardío, recortable):** PWA instalable, lectura sin conexión de las últimas alertas y reportes pendientes que se envían solos al volver la conexión, con endpoint idempotente (`Idempotency-Key`) y separación de `observed_at` y `received_at`. Solo se aborda después de los hitos centrales.
- **Datos de demostración** realistas (sembrados con migraciones o un seeder), de carreteras colombianas.

## 3. Estándares del frontend

- **Diseño propio, NO genérico.** Nada de aspecto "plantilla de dashboard" ni de kit de componentes sin personalizar. Debe tener identidad visual propia, coherente con el dominio (carreteras, carga, cartografía).
- **Primero se diseña, luego se codifica.** Cada pantalla parte de una dirección de diseño aprobada: tokens (color, tipografía, espaciado, radios, sombras, movimiento), componentes y estados.
- **Retroalimentación constante al usuario:** estados de carga (esqueletos), vacío, error recuperable y éxito en cada acción; toasts o confirmaciones claras; deshabilitar y mostrar progreso en envíos; mensajes de error comprensibles.
- **Responsivo de verdad** (móvil y escritorio) y accesible (teclado, foco, contraste, objetivos táctiles).
- **Todo dato visible viene de la API real.** Prohibido dejar pantallas con datos fijos o simulados en la versión de demo.
- Modo claro y oscuro, microinteracciones con propósito, rendimiento cuidado.

## 4. Fuera de alcance (NO hacer salvo aprobación explícita)

- Soporte offline más allá de la versión mínima (ver sección 2): fotos en cola, revisión manual de intentos inciertos, aislamiento sofisticado por cuenta y sincronización compleja en segundo plano.
- Notificaciones push.
- Integraciones de terceros que reemplacen trabajo del backend (autenticación externa, etc.).
- Optimizaciones o funciones pensadas para escala o usuarios reales.
- Nuevos documentos de planificación, informes o ADRs fuera de lo permitido en la sección 6.
- Refactors o limpiezas no ligados al hito actual.
- Sustituir el backend por mocks para "que se vea bien".

## 5. Reglas de trabajo

1. **Una porción vertical a la vez:** cada hito termina con una función completa de punta a punta (base de datos, API, interfaz, pruebas), funcionando contra el backend real.
2. **Commits por funcionalidad:** un commit convencional por funcionalidad completa y verificada, con alcance claro. Una entrega típica reúne uno o dos commits. La verificación incluye compilación, pruebas y Chrome DevTools cuando cambia la interfaz. No mezclar cambios no relacionados ni crear commits de trabajo en curso. Las correcciones de la misma funcionalidad se incorporan en su commit antes de pasar a la siguiente, sin reescribir el historial existente de `devlop`.
3. **Verifica antes de afirmar:** no declares algo "terminado" sin ejecutarlo contra el backend real y mostrar la evidencia (comandos y resultados).
4. **Pregunta antes de ampliar el alcance.** Si surge una idea fuera del filtro de la sección 1, anótala en una lista de "ideas aparcadas" y sigue.
5. **Sé honesto y directo:** si algo no se puede lograr gratis o es mala idea, dilo con alternativas.
6. Trabajo en la rama `devlop`. No hagas push ni despliegues sin autorización.
7. Cuando algo del legado (carpeta original en Java/Swing) aporte conocimiento del dominio, úsalo; no lo conserves por conservarlo.
8. Mantener la rama local `limpio` sin modificar `devlop`: por cada hito terminado, agregar un commit con el árbol exacto de su etiqueta y verificarlo. Informar el comando para avanzar `main` por fast-forward; no publicar ninguna rama sin autorización.

## 6. Documentación permitida (y nada más)

- `README.md` impecable: qué es, capturas, cómo ejecutarlo, arquitectura en un diagrama, decisiones clave y cómo recorrer la demo.
- OpenAPI generado desde el código.
- ADRs **breves** (máximo una página) solo para decisiones técnicas relevantes.
- Guion de la demo (una página).

## 7. Definición de terminado (por hito)

Compila, pruebas verdes en CI, funciona de punta a punta contra el backend real, la interfaz tiene todos sus estados, se ve bien en móvil y escritorio, README actualizado, y puedo demostrarlo en menos de un minuto.
