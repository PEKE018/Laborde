# Banco de medicamentos

## Funcionamiento

- `medicamentos.html` muestra solo los productos con saldo mayor que cero y los identifica como disponibles; no publica cantidades, notas de inventario ni movimientos. La pantalla consulta el backend y se actualiza cada minuto; si PHP o MariaDB no responde, muestra un error en vez de presentar un inventario desactualizado como si fuera actual.
- La disponibilidad y los nombres son información pública. Las cantidades y el historial de movimientos se conservan solo para administración. El sitio no reserva medicamentos ni recoge recetas, consultas, nombres de pacientes o datos clínicos.
- La advertencia visible indica que la receta médica es obligatoria para retirar cualquier medicamento y que el personal del Hospital debe verificarla.
- Cada movimiento de stock requiere un motivo interno. PHP valida el sentido del movimiento y le asigna fecha y hora de `America/Argentina/Cordoba`. El historial se conserva en el servidor y solo se consulta desde el panel autenticado; no se incluye en la respuesta pública ni se reemplaza con los datos enviados por el navegador.
- Los productos que llegan a cero dejan de aparecer en la lista pública, pero se conservan en el panel y en el historial. No se pueden borrar: para retirar existencias se registra una baja con saldo cero.

## Panel y permisos

El superadministrador verá **Banco de medicamentos** en el panel. Para una cuenta separada del Hospital, el administrador del hosting puede crearla desde la terminal del servidor:

```sh
cd ~/public_html
php cron/create-admin.php hospital@laborde.gob.ar "Equipo del Hospital" hospital
```

El comando pide la contraseña ocultándola y asigna únicamente el permiso `medicamentos`. El grupo `salud` existente mantiene sus permisos actuales. No se necesita importar SQL: el área reutiliza las tablas `admin_*`, las revisiones y la auditoría que ya están instaladas. Si se quiere habilitar una cuenta existente, el superadministrador debe coordinar con quien gestiona MariaDB la asignación del recurso `medicamentos`; no se ejecutó ningún cambio de permisos en la base.

Al crear o cambiar cantidades, el editor selecciona **Ingreso**, **Entrega**, **Ajuste** o **Baja / retiro** y escribe el motivo, visible solo en el historial administrativo. Cada publicación guarda el saldo y agrega un movimiento fechado por el servidor. Conviene publicar después de cada operación real para que cada una tenga su propio registro.

## Archivos y despliegue

No hay migración ni tablas nuevas de MariaDB. `medicamentos` se almacena como un documento más en `admin_content_documents`; su historial de versiones usa `admin_content_revisions`.

Subir por FTP:

- `medicamentos.html`
- `index.html`
- `js/pages/medicamentos.js`
- `js/pages/admin.js`
- `api/content.php`
- `api/admin/common.php`
- `api/admin/content.php`
- `cron/create-admin.php`
- `data/medicamentos.json`
- `css/pages/medicamentos.css`
- `css/pages/admin.css` si se publica el estilo del historial del panel

Después, entrar como superadministrador a `index-admin.html`, abrir **Banco de medicamentos**, cargar un medicamento y publicar. La página pública se encuentra en `medicamentos.html` y también tiene un acceso en la grilla de la portada. Para probar la cuenta del Hospital, crearla por CLI con el grupo `hospital` y confirmar que solo vea esa área.
