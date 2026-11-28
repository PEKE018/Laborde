# Web Municipal de Laborde

Sitio de frontend estático (HTML + CSS + JS puros, sin build), con endpoints PHP para el panel y las notificaciones. Los JSON de `data/` siguen siendo el contenido inicial y respaldo; al publicar desde el panel, la versión vigente se guarda en MariaDB.

## Probar en local
Los módulos JS y los `fetch` necesitan un servidor (no abrir con doble clic):
- VS Code: extensión **Live Server** → clic derecho en `componentes.html` → *Open with Live Server*
- o `npx serve .` / `python -m http.server 5500`

## Convenciones
- **Diseño**: solo se edita `css/tokens.css` para cambiar colores, tipografías o espaciados.
- **Contenido a completar**: cualquier texto `--!> así <--` se muestra resaltado (`.todo`) hasta que cargues el dato real.
- **Header/Footer**: se inyectan desde `js/core/components.js` con los datos de `data/site.json`. El encabezado se oculta al bajar y reaparece al subir; el pie agrupa contacto, enlaces y emergencias en desplegables accesibles. No se repiten en cada HTML.
- **Cada página nueva** necesita: `<body data-page="id">`, `<div id="site-header">`, `<div id="site-footer">`, los 4 CSS y `js/main.js`.
- **Accesibilidad (WCAG AA)**: enlace "Saltar al contenido", foco visible, botones de 44px, contraste verificado, `prefers-reduced-motion`.

## Publicación
El sitio es estático y se publica en el hosting existente por FTP. Las notificaciones meteorológicas requieren además PHP 8.1+, MariaDB, cURL, Composer y una tarea cron en ese hosting o en un servidor compatible. Revisá [docs/notificaciones-push.md](docs/notificaciones-push.md) antes de desplegarlas; la disponibilidad de PHP y cron no se puede deducir del acceso FTP.

### Notificaciones meteorológicas
La portada ofrece una suscripción voluntaria al pronóstico diario de Laborde, enviado mediante Web Push desde PHP. Las suscripciones se guardan en MariaDB. El título, mensaje, campos y destino se editan en `api/notification-config.php`.

### Panel administrativo por áreas
El acceso usa cuentas individuales en `index-admin.html`; cada cuenta ve las áreas que tiene asignadas y el servidor verifica esos permisos al leer y publicar. El superadministrador puede administrar las cuentas por área desde la sección **Cuentas**. El esquema SQL y la configuración de despliegue están documentados en [docs/panel-admin-areas.md](docs/panel-admin-areas.md). La primera cuenta superadministradora se crea desde CLI del hosting; el esquema todavía requiere importación y configuración por parte del administrador.

## Etapas
1. ✅ Fundaciones  2. ✅ Home  3. Trámites  4. Agenda / Hoy  5. Noticias y Guía  6. Teléfonos y Municipio  7. Admin y estados  8. Laborde

## Módulos de comunidad
- `historia.html` es la sección Laborde: primero ofrece accesos claros a Historia, Gobierno y Áreas; cada opción abre su contenido y permite volver al menú.
- El panel requiere cuentas individuales y permisos por área; las publicaciones se validan en el servidor. Historia se mantiene exclusivamente editando sus archivos en el proyecto; no está conectada al panel.
- El panel no debe recibir datos personales o clínicos. El acceso se limita a contenido municipal público y a las áreas asignadas a cada cuenta.

La portada prioriza trámites y servicios, muestra teléfonos de emergencia desde `data/site.json` y permite filtrar los accesos disponibles en esa misma página. El acceso Hospital y áreas de salud abre `hospital.html`, actualmente en desarrollo. Las noticias y su publicación se limitan a información municipal. El directorio de teléfonos se mantiene en `data/telefonos.json` y presenta contactos filtrables con enlaces para llamar y escribir por correo. Las apariciones al desplazarse y las transiciones respetan la preferencia del dispositivo por reducir movimiento; no se muestran estadísticas sin datos municipales validados.

`hoy.html` publica los turnos de farmacia cargados desde el panel municipal. Las páginas todavía pendientes de contenido (`agenda.html`, `guia.html` y `hospital.html`) muestran una presentación temporal con `assets/img/coding.png`. `noticias.html` publica el archivo municipal. `tramites.html` lista los trámites municipales (contenido en `data/tramites.json`): los de gestión en línea abren el portal municipal y el resto abre `tramite.html?id=…` con requisitos e información. La Oficina de Empleo incluye el formulario "Enviar CV", que usa `api/enviar-cv.php` (configurar `CV_DESTINATION_EMAIL`). `areas.html` es el directorio de áreas (`data/areas.json`); `municipio.html` redirige ahí por compatibilidad con enlaces anteriores.

`terminal.html` reúne los horarios de ómnibus disponibles, agrupados por Coata y LEP con sus logos en `assets/img/`.

### Agregar acontecimientos a Historia
Editá `data/historia.json` directamente. No uses el panel admin para esta sección. El archivo contiene las categorías y el arreglo `acontecimientos`; agregá allí un objeto por cada dato real documentado. La página ordena por `fechaInicio` (año, mes o fecha ISO `AAAA-MM-DD`) o, cuando no se conoce, por `ordenCronologico` (año aproximado). Los elementos sin fecha ni orden se muestran al final. Para fechas desconocidas, dejá `fechaInicio`, `fechaFin` y `ordenCronologico` en `null` y escribí `Fecha por investigar` o `Período sin determinar` en `periodo`.

Cada acontecimiento usa estos campos:
- `id`: identificador único; `titulo`, `descripcion` y `categoria`: contenido y categoría (el identificador de categoría debe estar en `categorias`).
- `fechaInicio`, `fechaFin`, `periodo` y `ordenCronologico`: fechas o período aproximado y orden. No inventes fechas.
- `tipo`: `acontecimiento` o `capsula`; `relevancia`: `principal` o `secundario`.
- `imagen`: nombre relativo dentro de `assets/img/` (o `null` si no hay imagen); `textoAlternativo`: descripción de la imagen.
- `fuentes`: arreglo de referencias con `referencia` y `tipo` (`documento`, `publicacion`, `fotografia`, `testimonio` u `otra`).
- `verificacion`: `verificado` o `pendiente`. Los datos pendientes se muestran identificados como pendientes de verificación.

`data/historia-demo.json` contiene solamente ejemplos ficticios para previsualizar el diseño. Se muestran únicamente mientras `data/historia.json` no tenga acontecimientos reales; al agregar el primero, los ejemplos dejan de aparecer. Podés mantenerlos para seguir teniendo una referencia de diseño o eliminarlos cuando ya no sean necesarios.
