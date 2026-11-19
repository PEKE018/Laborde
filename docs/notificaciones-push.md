# Notificaciones meteorológicas push

## Diagnóstico y alcance

El sitio es HTML/CSS/JavaScript estático. En el proyecto existe una conexión PHP `mysqli` a MariaDB y ahora se usa exclusivamente esa arquitectura para Web Push; no se usa Firebase. El dominio público respondió `HTTP 200` con `Server: nginx` y una caché de siete días. Eso confirma HTTPS y el servidor HTTP visible, pero no demuestra que el plan contratado ejecute PHP, permita conexiones salientes, tenga las extensiones requeridas o permita cron. El acceso FTP por sí solo no permite configurar esas capacidades.

El envío consulta Open-Meteo para las coordenadas de Laborde (-33.156, -62.850), con zona horaria `America/Argentina/Cordoba`. Si la API no responde, el JSON es inválido o falta la temperatura/condición actual, no envía. Los campos diarios ausentes se informan como “sin dato”. La portada no incluye un botón de prueba local; para validar el envío se usa el comando manual indicado abajo.

## Esquema MariaDB propuesto (no aplicado)

No se ejecutó SQL ni se alteró ninguna base. El esquema necesario está en `mariadb/push-notifications.sql` y agrega dos tablas nuevas, sin tocar tablas municipales:

- `push_subscriptions`: endpoint Web Push y sus claves, deduplicados con SHA-256 del endpoint. El hash se usa como clave porque indexar una URL de 2048 caracteres en `utf8mb4` puede superar el límite de índices de MariaDB.
- `push_notification_runs`: una fila por fecha local, con estado y conteo de entregas. Evita duplicados entre ejecuciones y permite auditar errores.

Antes de aplicarlo, el administrador debe confirmar la base correcta y tomar un backup. Luego debe ejecutar ese archivo SQL una sola vez y dar al usuario de la aplicación permisos de `SELECT`, `INSERT`, `UPDATE` y `DELETE` sobre esas dos tablas. Los endpoints ya no intentan crear tablas al recibir peticiones.

## Requisitos del hosting y configuración del administrador

Pedir al administrador/hosting que confirme y habilite:

1. PHP 8.1 o superior para `/api/*.php` y PHP CLI compatible, con `mysqli`, `curl`, `mbstring` y `openssl`.
2. Salida HTTPS desde PHP/CLI hacia `api.open-meteo.com` y los servicios push de navegadores.
3. Acceso CLI a PHP y Composer para instalar `minishlink/web-push` (PHP 8.1+). Si no hay Composer en el servidor, preparar `vendor/` en un entorno compatible y subirlo por FTP.
4. Una tarea cron diaria ejecutable en la zona horaria indicada. Si cron no existe en el plan, el administrador debe ofrecer un scheduler equivalente que ejecute el mismo comando de forma desatendida.
5. Variables de entorno PHP/CLI, fuera del directorio público y sin guardarlas en este repositorio:

   - `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS`
   - `PUSH_PUBLIC_KEY`, `PUSH_PRIVATE_KEY`, `PUSH_SUBJECT`
   - `SITE_URL` (por defecto `https://v3.laborde.gob.ar`)

Después de instalar Composer, un administrador puede generar el par VAPID en una terminal privada con `php -r 'require "vendor/autoload.php"; print_r(\Minishlink\WebPush\VAPID::createVapidKeys());'`. No ejecutar esto como una tarea cron ni guardar la salida en logs: incluye la clave privada. La clave pública también se copia a `vapidPublicKey` en `push-config.js`; en el servidor se configuran `PUSH_PUBLIC_KEY` y `PUSH_PRIVATE_KEY` del mismo par. Usar `PUSH_SUBJECT=mailto:municipio@laborde.gob.ar` si esa dirección existe y se monitorea, o una URL HTTPS oficial del sitio. Las claves VAPID deben conservarse y no regenerarse después de que haya suscripciones activas.

Por FTP se pueden subir los archivos de código y recursos, pero no se pueden crear variables de entorno del proceso, aplicar SQL, instalar tareas cron ni confirmar extensiones PHP. No subir `api/config.php` con secretos, `.env`, claves privadas ni datos de suscripciones al área pública. Si el proveedor no permite secretos de entorno, pedirle un mecanismo de configuración fuera del document root. No poner secretos dentro de PHP accesible por URL.

El hosting usa caché pública de siete días. Al publicar, solicitar al administrador que purgue la caché o reduzca temporalmente el TTL de `index.html`, `push-config.js`, `js/modules/weather-notifications.js` y `service-worker.js`; de otro modo algunos vecinos podrían seguir cargando el JavaScript anterior. El service worker debe poder servirse desde `/service-worker.js` con alcance raíz.

## Publicación y activación

1. Resolver primero el esquema anterior con el administrador: backup, ejecución de `mariadb/push-notifications.sql` y permisos de aplicación. No se crea otra base de datos.
2. Configurar las variables de entorno y verificar las extensiones/versión de PHP, la salida HTTPS y Composer.
3. Instalar dependencias desde la raíz del proyecto con `composer install --no-dev --classmap-authoritative`. Si se instala fuera del hosting, usar una versión de PHP compatible y subir `vendor/` por FTP junto a `composer.json`.
4. Pegar solo la VAPID pública en `push-config.js`. No editar `api/config.php` para pegar secretos.
5. Subir por FTP `index.html`, `push-config.js`, `service-worker.js`, `js/modules/weather-notifications.js`, los endpoints PHP en `api/`, `api/notification-config.php`, `api/db.php`, `api/config.php`, `cron/send-daily-weather.php`, `composer.json` y `vendor/` si corresponde. Mantener `cron/`, `api/` y `vendor/` protegidos contra descarga de archivos no ejecutables; pedir al administrador reglas para bloquear acceso HTTP directo al directorio `cron/` y a `vendor/`.
6. Confirmar que `https://v3.laborde.gob.ar/service-worker.js` responda como JavaScript y no quede servido con una caché obsoleta.
7. Configurar el cron indicado abajo y revisar su salida/logs.

## Contenido de la notificación

Editar solo `api/notification-config.php`:

- `title`: título push.
- `message`: mensaje con `{temperature}`, `{condition}`, `{maximum}`, `{minimum}` y `{precipitation_probability}`. Se puede eliminar cualquier placeholder y su texto para quitar esa medición.
- `link`: destino HTTPS del mismo dominio del sitio.

La información meteorológica se consulta en cada ejecución. No se reutilizan datos viejos ni se inventan valores para los campos requeridos. Las mediciones diarias opcionales que Open-Meteo no devuelva aparecerán como “sin dato”.

## Prueba de envío manual

Antes de enviar notificaciones, el administrador puede validar el entorno CLI sin mandar ningún push:

```sh
php /ruta/privada/del/sitio/cron/send-daily-weather.php --check
```

El preflight comprueba PHP CLI 8.1+, extensiones, dependencias Composer, claves VAPID, conexión/esquema MariaDB y consulta de Open-Meteo. Solo hace lecturas y no modifica la base ni envía notificaciones. Si el hosting no ofrece SSH, el administrador puede ejecutarlo como tarea cron de una sola vez y revisar la salida del cron.

El comando manual envía a **todas las suscripciones activas**, por eso requiere dos opciones explícitas. El administrador debe ejecutarlo por SSH/terminal con las variables de entorno configuradas:

```sh
cd /ruta/privada/del/sitio
php cron/send-daily-weather.php --send-now --confirm-all-subscribers
```

La salida informa entregas exitosas y fallidas; también se registran detalles de fallo en el log de PHP. La prueba manual no consume la fecha de ejecución automática. No ejecutarlo si no se desea notificar a todos los vecinos suscriptos.

## Programación diaria y duplicados

El comando del cron es:

```sh
php /ruta/privada/del/sitio/cron/send-daily-weather.php --scheduled
```

Configurar en el scheduler:

```cron
0 13 * * * php /ruta/privada/del/sitio/cron/send-daily-weather.php --scheduled
```

La zona horaria del cron/scheduler debe establecerse como `America/Argentina/Cordoba`. Si el panel solo usa la zona del servidor, el administrador debe configurar el scheduler en esa zona o convertir el horario según el reloj del servidor. El script también identifica la fecha local con esa zona.

Un bloqueo MariaDB evita ejecuciones simultáneas y `push_notification_runs` impide repetir una fecha ya completada. Si falla la ejecución, su estado se registra como `failed`, se informa en logs y no se envía contenido meteorológico incompleto. Se puede volver a ejecutar manualmente con `--scheduled` tras corregir la causa; si el envío se completó, el registro evita duplicarlo. Revisar el log del cron/PHP y `push_notification_runs` para confirmar hora, estado y conteos.

## Seguridad y mantenimiento

- La API exige POST JSON, origen exacto del sitio, tamaño máximo de cuerpo y endpoints HTTPS de proveedores push reconocidos. Las consultas SQL están parametrizadas y la suscripción se deduplica por hash.
- CORS/origen no reemplaza limitación de tráfico. Pedir al administrador rate limiting razonable para `/api/subscribe.php` y `/api/unsubscribe.php` y bloqueo HTTP de `cron/` y `vendor/`.
- En la primera visita, cuando el servicio esté configurado y el navegador sea compatible, se abre un diálogo con la opción del pronóstico diario. La elección “Ahora no” se recuerda en ese navegador; el vecino puede reabrir preferencias desde la tarjeta de clima. La solicitud de permiso del navegador ocurre solo después de que el vecino elige activar.
- La baja solo se confirma cuando el backend responde bien; también se elimina la suscripción del navegador. La preferencia de notificaciones se puede cambiar desde el mismo diálogo.
- Envíos rechazados como endpoint expirado se eliminan de MariaDB. Otros errores se contabilizan y quedan en logs.
- El endpoint y las claves de suscripción son datos sensibles operativos. Restringir permisos de base y acceso a backups/logs.

## Verificación en dispositivos

1. Publicar en HTTPS y completar las claves/configuración del hosting. En la primera visita a la portada, confirmar que aparece el diálogo de preferencias en un navegador compatible. También debe poder abrirse desde “Preferencias de notificaciones” en la tarjeta de clima.
2. Elegir “Pronóstico diario” y activar. Aceptar el permiso del navegador. Cerrar la pestaña y luego ejecutar la prueba manual anterior; verificar que llegue la notificación con el clima real.
3. Abrir las preferencias, desmarcar “Pronóstico diario” y guardar. Ejecutar otra prueba manual y comprobar que ese dispositivo ya no reciba el push.
4. Revisar Android/Chrome, escritorio Chrome/Firefox/Edge y Safari/iOS según dispositivos disponibles. En iPhone/iPad se requiere iOS/iPadOS 16.4 o posterior y añadir el sitio a la pantalla de inicio antes de habilitar Web Push. Compatibilidad y entrega final dependen también de los permisos del sistema operativo, ahorro de batería y políticas del navegador.
5. Confirmar con el administrador la ejecución automática de las 13:00 y revisar log del cron más la fila de ese día en `push_notification_runs`.

La respuesta HTTP pública confirma HTTPS y Nginx, pero no prueba PHP, MariaDB, cron ni permisos de configuración del hosting. Hasta recibir esa confirmación, desplegar el frontend por FTP no activa el envío automático.

## Avisos municipales urgentes

La publicacion desde el area Hoy intenta entregar el push en la misma solicitud. El cron por minuto es respaldo para pendientes y procesa los vencimientos. Se reutilizan las tablas actuales; la vigencia de 1 a 672 horas y el cierre de avisos del navegador estan explicados en [docs/avisos-urgentes.md](avisos-urgentes.md).

El envio diario meteorologico de las 13:00 sigue independiente y sin cambios.
