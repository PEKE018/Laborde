# Acceso al panel municipal por áreas

La vista **Municipio** edita los edificios municipales que se muestran en el pie de página, incluidas dirección, teléfonos, correo y horario. También permite mantener el contacto general de respaldo, que se usa si no hay edificios cargados.

## Diseño

El ingreso usa una URL y una pantalla comunes en `index-admin.html`, con una cuenta individual por persona. El menú y los documentos disponibles se filtran por permisos. El servidor PHP vuelve a comprobar el permiso en cada lectura y publicación; ocultar una sección en JavaScript no cuenta como control de seguridad.

Los recursos asignables son `site` (datos institucionales), `hoy` (farmacia y avisos), `eventos`, `noticias` y `medicamentos`. El comando de cuentas acepta los grupos `municipio` (`site`), `salud` (`hoy` y `medicamentos`), `hospital` (`medicamentos`), `agenda` (`eventos`) y `noticias`. Una cuenta puede tener más de un grupo. La cuenta `superadmin` puede acceder a todo.

El panel conserva sus formularios, pero el botón Publicar guarda el documento en MariaDB mediante una API con sesión, token CSRF y control de área. El sitio público consulta los documentos publicados por `api/content.php`; si un documento todavía no se publicó en MariaDB, el endpoint lee el JSON actual de `data/`. Así se puede activar el panel por etapas sin interrumpir el contenido existente. Historia sigue fuera del panel.

### Avisos y actividades de la portada

- En el área **Hoy**, las cuentas autorizadas pueden agregar, editar y quitar avisos municipales. Al publicar, se guarda el documento `hoy` en MariaDB y la portada usa su lista `avisos`.
- En el area **Agenda**, las cuentas autorizadas pueden agregar, editar y quitar actividades con fecha y hora. La portada muestra hasta tres actividades dentro de los siguientes siete dias; `agenda.html` muestra la agenda completa con filtros de proximas, pasadas y todas.
- La portada toma los documentos de `api/content.php`. Si el backend no está disponible, usa `data/hoy.json` y `data/eventos.json` como respaldo de lectura. Esos respaldos ya no incluyen avisos o actividades de ejemplo.
- La publicación desde el panel depende de PHP ejecutándose en `/api/`, de las credenciales de MariaDB configuradas y de las tablas `admin_*` importadas. Hasta que el hosting habilite eso, los cambios quedan en el navegador y no se publican para todos.

### Farmacias de turno

- En **Hoy**, cada farmacia se carga una sola vez con nombre, dirección y teléfonos. Se puede archivar desmarcando “Disponible para próximos turnos”; las referencias históricas se conservan.
- Los turnos se cargan por fecha. La fecha indica el inicio a las 08:00 (hora de Laborde) y termina a las 08:00 del día siguiente. El sitio determina el turno activo automáticamente en `America/Argentina/Cordoba`, incluyendo el cambio de día a las 08:00.
- Las flechas permiten intercambiar la farmacia asignada entre fechas futuras; las fechas no cambian. Los cambios inesperados se corrigen editando solo el turno afectado. No se calcula la rotación alfabética porque puede haber modificaciones de último momento.
- El catálogo y las asignaciones se guardan en el documento JSON `hoy` ya persistido en `admin_content_documents`; no se crean ni modifican tablas MariaDB. La estructura nueva es `farmacias: [{id, nombre, direccion, telefono, tel, activa}]` y `turnos_farmacia: [{fecha: "AAAA-MM-DD", farmacia_id}]`.
- En la primera carga, agregá el directorio de farmacias y asigná las fechas que estén confirmadas. El campo previo `farmacia` se mantiene como respaldo de lectura hasta publicar datos nuevos.

### Portal de noticias

- `noticias.html` muestra únicamente información municipal. Cada artículo tiene una URL propia mediante `?noticia=ID`; desde el inicio se muestra la noticia municipal más reciente en grande y las dos siguientes a la derecha. Las demás quedan disponibles en el archivo, sin borrarse.
- Desde **Noticias** en el panel se cargan título, fecha, sección municipal, resumen, desarrollo, fotos y videos. La edición usa una pantalla completa, separada del listado. El cuerpo es texto plano: separá los párrafos dejando una línea en blanco. No pegues HTML.
- El selector permite elegir archivos desde PC o móvil. Se admiten imágenes JPG, PNG, WebP y AVIF de hasta 10 MB, y videos MP4, WebM o MOV de hasta 50 MB por archivo. Los videos se muestran con controles y conservan su proporción; MP4 es el formato recomendado para mayor compatibilidad.
- Las imágenes se guardan en `assets/img/noticias/` y los videos en `assets/media/noticias/`; ambas carpetas deben ser escribibles por PHP y llevan un `.htaccess` que bloquea la ejecución de scripts. El servidor debe tener PHP Fileinfo. Configurá `upload_max_filesize` en al menos `50M` y `post_max_size` en al menos `55M`; si no, PHP rechazará los videos antes de que los valide la aplicación. El endpoint limita a 30 archivos por hora por sesión.
- Si se quita de una noticia una foto o un video que ya se subió, el archivo queda en el servidor sin asociar; se puede limpiar luego por FTP cuando se confirme que ningún artículo lo usa.
- Las categorías antiguas Municipalidad y Obras se consideran municipales. Las noticias de Comunidad, Cultura y Deportes ya no se muestran; al publicar cambios en **Noticias**, esos registros dejan de formar parte del documento vigente.
- El contenido sigue guardándose en el documento `noticias` existente en MariaDB. No hace falta importar SQL ni crear tablas nuevas.

### Documentos municipales

- En **Municipio**, la seccion **Documentos municipales** permite agregar, editar y quitar presupuestos, balances y ordenanzas. Cada documento tiene tipo, año, numero opcional, titulo, descripcion opcional y un PDF.
- Los PDF se suben al servidor desde el panel, con un limite de 25 MB por archivo. Se admiten documentos de 2017 a 2100; el archivo se guarda en `assets/img/PDFs/{año}/` con un nombre generado por el servidor.
- Los cuatro PDF de presupuestos y balances ya existentes conservan sus rutas en la carpeta raiz de `assets/img/PDFs/`; las nuevas cargas se guardan en la subcarpeta del año.
- Agregar, editar o quitar documentos cambia el borrador de **Municipio**. Para hacer los cambios visibles, tambien hay que usar el boton **Publicar** del panel.
- El Concejo Deliberante muestra automaticamente los documentos publicados: presupuestos y balances en sus paneles y ordenanzas agrupadas por año. Para agregar ordenanzas de nuevos años no hace falta editar el HTML.
- Quitar un registro no borra el PDF del servidor. Si se sube un PDF y luego se descarta el borrador, el archivo queda sin asociar; se puede limpiar por FTP una vez confirmado que ningun documento lo usa.
- La carpeta `assets/img/PDFs/` y sus subcarpetas deben permitir lectura publica y escritura por PHP. Mantener el `.htaccess` para impedir el listado y la ejecucion de archivos.

## Esquema propuesto

El archivo `mariadb/admin-access.sql` agrega seis tablas: `admin_users` (cuentas y hashes de contraseña), `admin_user_areas` (permisos), `admin_login_attempts` (bloqueo temporal por intentos), `admin_content_documents` (contenido vigente), `admin_content_revisions` (versiones previas) y `admin_audit_log` (inicios/cierres y publicaciones). No modifica las tablas municipales ni las dos tablas de notificaciones push. No se ejecuta automáticamente.

Antes de importarlo, confirmar con el administrador que la base sea `v3labordegob_v3` y que exista un backup. El usuario MariaDB de la aplicación necesita:

- `SELECT`, `INSERT`, `UPDATE` y `DELETE` sobre las tablas `admin_*`.
- Los permisos ya acordados para notificaciones push, si se mantienen en el mismo usuario.

PHP también necesita permiso de lectura sobre los JSON de `data/` para usarlos como contenido inicial hasta que un área publique por primera vez.

## Primeras cuentas

Un administrador del hosting debe importar el SQL una sola vez y ejecutar el alta inicial desde CLI interactiva. El script no acepta contraseñas en argumentos y las solicita sin mostrarlas:

```sh
php /ruta/privada/del/sitio/cron/create-admin.php admin@laborde.gob.ar "Nombre del administrador" superadmin
```

La primera cuenta obligatoriamente debe ser `superadmin`. Después se pueden crear cuentas individuales por área, también desde CLI:

```sh
php /ruta/privada/del/sitio/cron/create-admin.php prensa@laborde.gob.ar "Equipo de Prensa" noticias
php /ruta/privada/del/sitio/cron/create-admin.php hospital@laborde.gob.ar "Hospital Municipal" salud
php /ruta/privada/del/sitio/cron/create-admin.php cultura@laborde.gob.ar "Área de Cultura" agenda
```

Para asignar más de un grupo, separarlos con coma; por ejemplo `noticias,agenda`. La contraseña inicial se comunica por un canal seguro. Una vez iniciado el panel como superadministrador, la sección **Cuentas** permite crear y editar cuentas por área, reasignar permisos, cambiar contraseñas y desactivar cuentas. Las cuentas de superadministrador no se modifican desde la web. No existe registro público. El hosting debe bloquear el acceso HTTP al directorio `cron/`.

## Configuración y despliegue

1. Confirmar con el administrador el backup y que la cuenta de MariaDB de PHP tenga los permisos indicados; después importar `mariadb/admin-access.sql` en `v3labordegob_v3`. Este archivo solo propone las seis tablas nuevas y no se ejecutó desde el proyecto.
2. Configurar `DB_HOST`, `DB_PORT`, `DB_NAME=v3labordegob_v3`, `DB_USER=v3labordegob_v3`, `DB_PASS` y `SITE_URL=https://v3.laborde.gob.ar` para PHP web y CLI, mediante el mecanismo seguro del hosting. No poner contraseñas en archivos públicos ni en Git.
3. Confirmar PHP 8.1+, `mysqli` y HTTPS. Las sesiones usan cookies `HttpOnly`, `Secure` en el sitio HTTPS y `SameSite=Strict`.
4. Subir `index-admin.html`, `js/pages/admin.js`, `css/pages/admin.css`, los archivos de `api/admin/` (incluido `users.php`), `api/content.php` y `cron/create-admin.php` por FTP. Publicar también los módulos del sitio que ahora consultan `api/content.php`.
5. Pedir al hosting que purgue la caché o desactive caché prolongada para `api/content.php` y los JavaScript del sitio.
6. Un administrador del hosting debe ejecutar `cron/create-admin.php` desde una CLI interactiva del servidor para crear el superadministrador y las cuentas por área. El alta no se puede completar solo con FTP y el script rechaza la ejecución vía web. Cada usuario debe tener su propia cuenta; no compartir credenciales ni dar acceso FTP a editores de área.
7. El administrador debe bloquear por configuración del servidor el acceso HTTP al directorio `cron/`. El script de alta también exige CLI como defensa adicional.
8. Probar el ingreso de cada rol y verificar que las demás áreas devuelvan permiso denegado al servidor, incluso si se manipula la URL.

Los editores trabajan solo con contenido municipal público. No cargar diagnósticos, DNI ni datos personales o clínicos de pacientes.

## Push por avisos municipales

Al publicar o editar un aviso, el servidor intenta enviar el push durante la publicacion; el cron cada minuto procesa los pendientes y el vencimiento. Cada aviso tiene vigencia de 1 a 672 horas (24 por defecto), se oculta al vencer y queda en el panel para historial/borrado. Ver `docs/avisos-urgentes.md` para despliegue y prueba.
