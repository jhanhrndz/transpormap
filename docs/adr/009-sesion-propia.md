# ADR 009 · Sesión propia de TransporMap

**Estado:** Aprobado para H1, E2.

El frontend y la API comparten origen y el proxy reenvía `/v1` a Spring Boot. React conservará el JWT de acceso en memoria y lo enviará como Bearer. El refresh opaco se envía en una cookie `HttpOnly; Secure; SameSite=Strict; Path=/v1/auth/session` sin `Domain`. La ruta cubre tanto `POST /refresh` como `POST /logout` bajo ese prefijo, incluso si venció el JWT de acceso. Spring Security entrega un token CSRF enmascarado para que el cliente lo devuelva por encabezado en las operaciones de autenticación. `Secure` se configura por entorno y es obligatorio para la demo pública por HTTPS.

El JWT vence a los cinco minutos. La sesión vence tras 24 h de inactividad o siete días absolutos desde su creación. Spring Data JPA persiste el SHA-256 del refresh aleatorio de 256 bits. Una transacción bloquea la familia al renovar, consume el refresh anterior y lee el rol actual en PostgreSQL. Si se reutiliza un refresh consumido, la familia se revoca y hay que volver a iniciar sesión. El cliente evita reintentar automáticamente una renovación con respuesta perdida. E3 coordina renovación y cierre con Web Locks y difunde el cierre con BroadcastChannel. Si esa coordinación supera unas cuatro horas, se revisa su alcance.

Nimbus firma con **RS256** y valida con OAuth2 Resource Server. La firma asimétrica permite validar con material público. La aplicación carga el JWK privado de firma y su `kid` por entorno. Una rotación cambia el par y el identificador activos y conserva el JWK público anterior durante la ventana de cinco minutos. La validación restringe algoritmo, emisor, audiencia, expiración, rol y claves aceptadas.

Las cuentas nuevas y las sintéticas usan Argon2id con sal individual. Durante el arranque, el seeder actualiza los hashes bcrypt de las tres cuentas sintéticas de volúmenes anteriores. Cada intento de login ejecuta una verificación Argon2id con el mismo coste, usando un hash de relleno si no hay credencial compatible. El límite de intentos usa una ventana de un minuto por instancia, con topes globales y por correo normalizado o hash del refresh. Superar el límite devuelve `429`. El contador se reinicia al reiniciar el proceso.

El logout revoca la familia de refresh y elimina la cookie. Un JWT emitido puede seguir válido hasta cinco minutos. Aceptamos esa ventana para validar el JWT localmente. La alternativa de invalidación inmediata requiere consultar por sesión o token cada petición protegida, lo que añade latencia y una dependencia de disponibilidad de la base o del caché.

En R2.2, suspender una cuenta revoca todas sus familias en la misma transacción que registra la decisión. Inicio de sesión y renovación verifican el estado bajo el mismo bloqueo de cuenta. Cuando ambas operaciones necesitan bloquear una familia, primero bloquean la cuenta. Reactivar permite crear una sesión nueva y conserva la revocación de las anteriores.
