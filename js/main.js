import { fetchJSON, initReveal } from './core/utils.js';
import { applySavedTextSize, renderHeader, renderFooter } from './core/components.js';

// Raíz del sitio calculada desde este archivo: funciona en Firebase, GitHub Pages y desde /admin.
export const ROOT = new URL('../', import.meta.url);

applySavedTextSize();

async function boot() {
  const page = document.body.dataset.page || '';
  try {
    const site = await fetchJSON(new URL('data/site.json', ROOT));
    renderHeader(site, ROOT, page);
    renderFooter(site, ROOT);
  } catch (err) {
    console.error(err);
    document.querySelector('#site-header')?.replaceWith(Object.assign(document.createElement('p'), { className: 'alert alert--danger', textContent: 'No se pudo cargar el menú. Recargá la página.' }));
  }
  initReveal();
  // Cada página puede definir <script type="module" src="js/pages/xxx.js"> para su propia lógica.
}
boot();
