# Web Municipal de Laborde

Sitio estático (HTML + CSS + JS puros, sin build). Todo el contenido vive en `data/*.json`.

## Probar en local
Los módulos JS y los `fetch` necesitan un servidor (no abrir con doble clic):
- VS Code: extensión **Live Server** → clic derecho en `componentes.html` → *Open with Live Server*
- o `npx serve .` / `python -m http.server 5500`

## Convenciones
- **Diseño**: solo se edita `css/tokens.css` para cambiar colores, tipografías o espaciados.
- **Contenido a completar**: cualquier texto `--!> así <--` se muestra resaltado (`.todo`) hasta que cargues el dato real.
- **Header/Footer**: se inyectan desde `js/core/components.js` con los datos de `data/site.json`. No se repiten en cada HTML.
- **Cada página nueva** necesita: `<body data-page="id">`, `<div id="site-header">`, `<div id="site-footer">`, los 4 CSS y `js/main.js`.
- **Accesibilidad (WCAG AA)**: enlace "Saltar al contenido", foco visible, botones de 44px, contraste verificado, control de tamaño de texto, `prefers-reduced-motion`.

## Firebase Hosting
`firebase init hosting` → carpeta pública: `.` (o mové todo a `public/`) → SPA: **No**.
Recordá excluir `docs/` y `componentes.html` en `firebase.json` (`ignore`) antes de publicar.

## Etapas
1. ✅ Fundaciones  2. ✅ Home  3. Trámites  4. Agenda / Hoy  5. Noticias y Guía  6. Teléfonos y Municipio  7. Admin y estados (404, mantenimiento)
