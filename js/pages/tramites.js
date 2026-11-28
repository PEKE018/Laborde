import { $, esc, fetchJSON } from '../core/utils.js';
import { tramiteHref, tramiteLinkAttrs, NEW_TAB_NOTE } from '../core/directory.js';

const ROOT = new URL('../../', import.meta.url);
const results = $('#tramites-results');

function renderCard(tramite) {
  const external = Boolean(tramite.externo);
  return `<a class="directory-card directory-card--link" href="${esc(tramiteHref(tramite))}"${tramiteLinkAttrs(tramite)}>
    <span class="directory-card__top"><span class="directory-card__title">${esc(tramite.nombre)}</span><span class="directory-card__type directory-card__type--tramite">${esc(tramite.etiqueta || 'Trámite')}</span></span>
    <span class="directory-card__summary">${esc(tramite.descripcion)}</span>
    <span class="directory-card__open">${external ? 'Ir al portal municipal' : 'Ver información'}<span aria-hidden="true"> ${external ? '↗' : '→'}</span>${external ? NEW_TAB_NOTE : ''}</span>
  </a>`;
}

try {
  const data = await fetchJSON(new URL('data/tramites.json', ROOT));
  if (!Array.isArray(data.tramites)) throw new Error('El listado de trámites no tiene el formato esperado.');
  results.innerHTML = `<div class="directory-grid">${data.tramites.map(renderCard).join('')}</div>`;
} catch (error) {
  console.error('No se pudo cargar el listado de trámites.', error);
  results.innerHTML = '<div class="alert alert--danger" role="alert">No pudimos cargar los trámites. Probá recargar la página.</div>';
} finally {
  results.removeAttribute('aria-busy');
}
