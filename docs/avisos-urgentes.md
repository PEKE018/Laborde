# Avisos municipales urgentes

## Comportamiento

- El equipo que tenga permiso para el área **Hoy** publica el aviso desde el panel. Más adelante se puede restringir esa área a la cuenta que designe el municipio.
- Cada aviso tiene una vigencia editable de 1 a 672 horas. El valor inicial es 24 horas.
- PHP fija `publicado_en` y `vence_en` en UTC al publicar. El cliente no puede extender el vencimiento enviando una fecha propia.
- La portada deja de mostrar el aviso al vencer, incluso si ya estaba abierta. El aviso vencido queda en el historial/documento del panel para que se pueda revisar o borrar.
- El servidor intenta enviar Web Push durante la publicación. Si otro envío está usando la cola o faltan dependencias, el aviso queda pendiente para el cron cada minuto.
- El push pendiente tiene un TTL hasta la hora de vencimiento. El cron genera además una orden de cierre para intentar quitar del centro de notificaciones del navegador el aviso que ya se mostró.

Los navegadores y sistemas operativos controlan cómo mantienen y descartan las notificaciones. El cierre al vencer es un intento vía service worker y push; no se puede garantizar si el dispositivo está sin conexión, revocó permisos, suspendió el navegador o no acepta push silencioso. El texto de la tarjeta sí deja de mostrarse al vencer.

## Base de datos

No se agregan tablas ni columnas. Se reutilizan:

- `admin_content_documents` para el contenido y vencimiento de cada aviso.
- `push_municipal_notice_runs` para registrar los envíos, vencimientos, resultados y errores.
- `push_subscriptions` para los vecinos suscriptos.

Si `push_municipal_notice_runs` todavía no existe en la base del sitio, importar una sola vez el esquema existente `mariadb/push-municipal-notices.sql` en la base `v3labordegob_v3`. No ejecutar `admin-access.sql` para esta función.

## Hosting y despliegue

Subir por FTP los archivos PHP/JS y `service-worker.js` modificados, preservando las rutas. Mantener Composer, MariaDB y las claves VAPID configuradas como para el clima.

El cron de avisos debe correr cada minuto:

```cron
* * * * * php /home/v3labordegob/public_html/cron/dispatch-municipal-notices.php --scheduled
```

Confirmar con el administrador la ruta real de PHP y guardar stdout/stderr en un log privado fuera de `public_html`. El envío inicial no espera al cron; el cron completa los pendientes y procesa los cierres por vencimiento.

## Prueba

1. Iniciar sesión en el panel con una cuenta autorizada para **Hoy**.
2. Crear un aviso temporal con vigencia corta, por ejemplo 1 hora, y publicarlo.
3. Confirmar que aparece en la tarjeta de la portada y que los dispositivos suscriptos reciben el push.
4. Ver `push_municipal_notice_runs`: el envío debe pasar de `pending` a `sent` o `failed`, con conteos de entrega.
5. Al vencer, confirmar que la tarjeta ya no muestra el aviso. El cron debería registrar el cierre como otra fila.

Para acelerar una prueba de vencimiento, el administrador del hosting puede ejecutar una vez el cron después de vencer el aviso; no ejecutar manualmente sobre avisos reales sin revisar primero sus horarios. Las notificaciones ya visibles dependen del navegador para cerrarse al recibir el mensaje de cierre.
