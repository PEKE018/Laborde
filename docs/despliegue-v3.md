# Despliegue inicial en v3.laborde.gob.ar

Este documento prepara una copia del proyecto para el espacio nuevo. No se conecta al hosting ni modifica bases de datos. Mantener v2 activo hasta completar y validar v3.

## 1. Antes de usar las credenciales

El mensaje de acceso que se compartió contiene credenciales débiles y un enlace de sesión de cPanel. Pedir al administrador que cierre/revoque esa sesión y rote las claves de cPanel, FTP y MariaDB antes de iniciar sesión. Preferir SFTP/FTPS si está habilitado. No guardar contraseñas en este proyecto ni enviarlas por chat.

## 2. Archivos y dominio

El backend ahora usa como valores predeterminados `SITE_URL=https://v3.laborde.gob.ar`, `DB_NAME=v3labordegob_v3` y `DB_USER=v3labordegob_v3`. El administrador debe confirmar que sean exactamente los nombres configurados y establecer `DB_HOST`, `DB_PORT` y `DB_PASS` mediante el mecanismo privado de cPanel. Para web y CLI usar la misma configuración.

`api/notification-config.php` arma los enlaces de destino a partir de `SITE_URL`, así que no hay que cambiar URLs duplicadas al cambiar de host. `push-config.js` usa el origen actual y requiere que se pegue allí solo la clave pública VAPID; la privada se configura en el entorno del servidor, nunca en FTP dentro de un archivo público.

Subir los archivos de ejecución al document root asignado a `v3.laborde.gob.ar` (solo si cPanel confirma que ese directorio es `public_html`). Incluir el `.htaccess` del proyecto, los recursos web, `api/` y `cron/`. No subir `docs/`, `mariadb/`, credenciales ni archivos `.env`. No hay `vendor/` en esta copia: instalar Composer desde Terminal de cPanel o generar `vendor/` en un entorno PHP compatible y subirlo; nunca permitir que se descargue por HTTP. El `.htaccess` bloquea las rutas `cron/`, `vendor/`, `mariadb/`, `docs/`, archivos ocultos y SQL. Confirmar que los `.php` se ejecutan con PHP y no se descargan ni se muestran como texto.

## 3. MariaDB: esquema y contenido

Hacer backup de las bases v2 y v3 antes de migrar. En v3 se deben conservar el contenido municipal y las cuentas/roles si se quieren usar en el nuevo sitio.

Si `v3labordegob_v3` está vacía, una opción para mantener la estructura y los datos de administración es exportar desde v2 las tablas `admin_*` (estructura y datos) e importarlas en v3. No exportar datos de `push_subscriptions`, `push_notification_runs` ni `push_municipal_notice_runs`: las suscripciones están ligadas al service worker/origen v2 y los registros de ejecución/cola no deben arrastrarse. Instalar en la nueva base el esquema actual de push con `mariadb/push-notifications.sql` y `mariadb/push-municipal-notices.sql`; importar también `mariadb/admin-access.sql` solo si no se trasladaron ya las tablas `admin_*`. No ejecutar archivos que creen estructuras duplicadas.

Después de importar, comprobar que v3 tenga las tablas `admin_*` requeridas, `push_subscriptions`, `push_notification_runs` y `push_municipal_notice_runs`. La cuenta SQL de la aplicación debe tener solo los permisos necesarios sobre esas tablas. Revisar las cuentas administrativas y restablecer contraseñas de usuarios si corresponde.

Si la base ya tenía las tablas del panel pero fue creada antes del endurecimiento de autenticación, ejecutar `mariadb/admin-access-migration-2026-11.sql` después del backup. La migración es idempotente: agrega `admin_users.credential_version` si falta y crea `admin_account_login_attempts`. La columna permite invalidar todas las sesiones activas de una cuenta cuando se cambia su contraseña o se la desactiva.

Las suscripciones no se copian: los vecinos deben suscribirse voluntariamente otra vez al visitar v3. No activar el cron de v3 mientras el envío de v2 siga activo si ambos usan las mismas suscripciones/base de datos.

## 4. PHP, Composer, VAPID y cron

### Configuración privada de MariaDB para web y CLI

El proyecto puede leer un archivo PHP privado ubicado un nivel por encima de `public_html`: `/home/USUARIO_CPANEL/laborde-private.php`. Crealo desde el Administrador de archivos de cPanel fuera de `public_html` y guardalo con permisos `600` si cPanel permite cambiarlos. No lo subas al repositorio ni por FTP dentro de la carpeta pública.

Contenido de ejemplo (reemplazar los valores localmente; no compartir la contraseña):

```php
<?php
return [
    'DB_HOST' => 'localhost', // usar solo si el hosting confirma este valor
    'DB_PASS' => 'CONTRASENA_ROTADA_DE_MARIADB',
    // Agregar DB_PORT, DB_NAME o DB_USER solo si el hosting confirma otros valores.
    // Cuando se generen, PUSH_PUBLIC_KEY, PUSH_PRIVATE_KEY y PUSH_SUBJECT también pueden ir aquí.
];
```

`api/config.php` ya carga ese archivo tanto desde PHP web como desde CLI. Los valores definidos en el entorno del proceso tienen prioridad sobre el archivo privado. Probar la conexión desde Terminal, en la raíz del proyecto, sin mostrar ni pegar la contraseña:

```sh
php -r 'require "api/db.php"; getConnection(); echo "DB_OK\n";'
```

Si aparece `DB_OK`, PHP CLI conecta a MariaDB. Si sale `Access denied`, pedir al administrador que confirme usuario, contraseña y privilegios sobre la base. El hosting debe permitir que PHP lea el archivo privado desde el directorio de la cuenta.

El administrador debe confirmar PHP 8.1 o posterior para web y CLI, extensiones `mysqli`, `curl`, `mbstring`, `openssl`, Composer y salida HTTPS. Instalar `minishlink/web-push` (o subir un `vendor/` generado en un entorno compatible). Configurar variables privadas `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS`, `SITE_URL`, `PUSH_PUBLIC_KEY`, `PUSH_PRIVATE_KEY` y `PUSH_SUBJECT`.

Crear/configurar VAPID: guardar la clave pública en `push-config.js` y la privada solo como variable segura del servidor. La clave pública y privada tienen que pertenecer al mismo par.

Cuando la URL, PHP, base y claves estén listas, configurar los cron desde cPanel con rutas absolutas reales:

```cron
0 13 * * * php /ruta/absoluta/al/proyecto/cron/send-daily-weather.php --scheduled
* * * * * php /ruta/absoluta/al/proyecto/cron/dispatch-municipal-notices.php --scheduled
```

El administrador debe seleccionar `America/Argentina/Cordoba` para el cron diario o ajustar su hora a la zona del servidor. Confirmar cómo cPanel define esa zona. Guardar salida y errores del cron en logs privados, fuera del directorio público.

## 5. Verificación y cambio de uso

1. Revisar `https://v3.laborde.gob.ar/` y `https://v3.laborde.gob.ar/service-worker.js`; el segundo debe devolver JavaScript.
2. Confirmar en las respuestas HTTP las cabeceras `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` y `Permissions-Policy`, y que `cron/`, `vendor/`, `mariadb/`, `docs/` y archivos `.sql` devuelvan 403.
3. Ejecutar la suite focalizada del proyecto antes de publicar: `php tests/run.php`. Debe terminar con `OK` y no modifica datos reales.
4. En el terminal de cPanel ejecutar `php /ruta/absoluta/al/proyecto/cron/send-daily-weather.php --check`; corregir cualquier extensión, Composer, conexión o clave faltante.
5. Probar una suscripción desde un dispositivo compatible en v3. Después ejecutar manualmente el envío meteorológico solo si se acepta que llegue a todas las suscripciones activas de v3.
6. Publicar un aviso de prueba desde el panel, comprobar que aparece en `push_municipal_notice_runs` y esperar el ciclo de cron (hasta un minuto); luego retirar el aviso de prueba.
7. Comprobar el registro diario en `push_notification_runs` después de las 13:00 de Argentina y revisar logs de ambos cron.
8. Mantener v2 disponible durante la validación. Cambiar enlaces oficiales/redirecciones solo después de la aprobación del municipio y de confirmar que login, contenido, suscripciones, API y cron funcionan en v3.

La tarjeta nativa de Web Push la dibuja el sistema operativo/navegador; el sitio controla título, texto, icono y URL de destino.
