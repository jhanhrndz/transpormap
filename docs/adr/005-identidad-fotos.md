# ADR 005 — Identidad y fotos protegidas

**Estado:** dirección aceptada para desarrollo local; despliegue Supabase condicionado a revisar cuenta, cuotas y políticas. **Fecha de evaluación:** 2026-11-23.

## Contexto

Las alertas y sus fotos requieren una cuenta activa. La PWA debe poder conservar una foto de hasta 5 MB sin red y cargarla luego. Una URL firmada que alguien ya recibió es una credencial portable hasta expirar; cerrar sesión o retirar la alerta no borra la copia local del receptor.

## Opciones evaluadas

1. **Supabase Auth + bucket privado de Supabase Storage, mediado por Spring.** El plan Free vigente lista 1 GB de archivos, 5 GB de egress, 5 GB de cached egress, máximo de 50 MB por archivo, sin backups automáticos y pausa tras una semana de inactividad. Los objetos privados aplican RLS; las URL firmadas tienen vigencia limitada, pero el CDN y la caché del navegador pueden seguir entregando respuestas autorizadas hasta que caduque el JWT o `cacheControl`.
2. **Supabase Auth + Cloudinary Free.** Cuesta $0 sin tarjeta y trae 25 créditos/mes; un crédito equivale a 1 GB administrado, 1 GB de ancho de banda de imágenes o 1.000 transformaciones. La entrega autenticada con enlaces firmados permite el uso básico, pero los tokens temporales/cookies requieren Advanced, listado en US$249/mes. Los enlaces firmados pueden compartirse durante su validez.
3. **Filesystem del proyecto local.** Sin cargos ni servicios adicionales, fácil de ejecutar y probar; no conserva archivos al mover el demo a un host efímero y requiere backups por separado.

Fuentes primarias: [precios Supabase](https://supabase.com/pricing), [bucket privado](https://supabase.com/docs/guides/storage/buckets/fundamentals), [caché y revocación Supabase](https://supabase.com/kb/troubleshooting/storage-private-bucket-files-still-accessible-after-remove-access-or-logout), [precios Cloudinary](https://cloudinary.com/pricing), [control de acceso Cloudinary](https://cloudinary.com/documentation/control_access_to_media).

## Decisión

- **Para el desarrollo local:** interfaz `PhotoStorage` con implementación filesystem bajo `./var/photos`, excluida de Git. Nunca se confía en el nombre enviado por el cliente.
- **Para un futuro demo público, si se autoriza y siguen cumpliendo las cuotas:** bucket privado Supabase accedido solo por Spring. La aplicación no recibe URL permanente ni credencial de Storage; cada lectura pasa por autenticación activa y política de alerta. Las claves de servicio permanecen en el servidor. No se habilitará Cloudinary para archivos privados bajo el plan gratuito porque la capacidad de token temporal recomendada no está incluida.
- Las imágenes se limitarán a 5 MB de entrada, se verificará el contenido real, se impondrá un límite de dimensiones y se re-encodearán para retirar metadatos antes de persistir. En offline, el Blob viaja junto al intento local y se carga tras revalidar la sesión. La alerta de texto no se revierte si la carga posterior falla.

## Consecuencias y riesgos

- Localmente, reinstalar/limpiar el proyecto elimina evidencia y no simula backups ni acceso desde otras instancias.
- Hosted Supabase Free puede pausarse y no da backups automáticos. Hay cuotas compartidas y umbrales de salida; no se considera lista para un servicio de producción ni 24/7.
- Proxy de Spring mejora la autorización al retirar alertas, pero añade egreso y carga al backend. `Cache-Control: no-store` reduce copias automáticas, no borra las que una persona guardó mientras tenía permiso.
- No se promete cumplimiento legal, detección de todo archivo malicioso, ni revocación de una copia ya descargada. Mantener política, consentimiento, retención y eliminación como requisitos pendientes de revisión humana.
