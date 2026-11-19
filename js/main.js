import { fetchPublicContent, initReveal } from './core/utils.js';
import { renderHeader, renderFooter } from './core/components.js';
import { initWeatherNotifications } from './modules/weather-notifications.js';

// Raíz del sitio calculada desde este archivo: funciona en el hosting estático y desde /admin.
export const ROOT = new URL('../', import.meta.url);

// La app web puede instalarse desde cualquier página del sitio.
if ('serviceWorker' in navigator && window.isSecureContext) {
  const serviceWorkerUrl = new URL('service-worker.js', ROOT);
  navigator.serviceWorker.register(serviceWorkerUrl, { scope: ROOT.pathname })
    .catch(err => console.warn('No se pudo registrar el service worker.', err));
}

async function boot() {
  const page = document.body.dataset.page || '';
  try {
    const site = await fetchPublicContent('site', ROOT);
    renderHeader(site, ROOT, page);
    renderFooter(site, ROOT);
    initWeatherNotifications({
      openButton: document.querySelector('#accessibility-preferences-button'),
      dialog: document.querySelector('#accessibility-preferences-dialog'),
      choice: document.querySelector('#daily-weather-choice'),
      saveButton: document.querySelector('#notification-preferences-save'),
      laterButton: document.querySelector('#notification-preferences-later'),
      status: document.querySelector('#notification-preferences-status'),
      autoPrompt: page === 'inicio'
    });
  } catch (err) {
    console.error(err);
    document.querySelector('#site-header')?.replaceWith(Object.assign(document.createElement('p'), { className: 'alert alert--danger', textContent: 'No se pudo cargar el menú. Recargá la página.' }));
  }
  initReveal();
  // Cada página puede definir <script type="module" src="js/pages/xxx.js"> para su propia lógica.
}
boot();
