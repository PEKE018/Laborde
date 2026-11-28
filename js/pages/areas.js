import { $, esc, fetchJSON } from '../core/utils.js';
import { openModal } from '../core/ui.js';
import { normalize, phoneBook, contactDetails, tramiteHref, tramiteLinkAttrs } from '../core/directory.js';

const ROOT = new URL('../../', import.meta.url);
const results = $('#directory-results');
const search = $('#directory-search');
const count = $('#directory-count');
const empty = $('#directory-empty');

function contactFor(area, book) {
  return area.contacto ? book.byName.get(normalize(area.contacto)) : null;
}

function renderArea(area, book, tramitesById) {
  const contact = contactFor(area, book);
  const related = (area.tramites || []).map(id => tramitesById.get(id)).filter(Boolean);
  const subtitle = contact?.direccion || 'Consultá en los edificios municipales';
  return `<button class="directory-card directory-card--button" type="button" data-area-id="${esc(area.id)}" aria-haspopup="dialog">
    <span class="directory-card__top"><span class="directory-card__title">${esc(area.nombre)}</span><span class="directory-card__type">Área</span></span>
    <span class="directory-card__summary">${esc(subtitle)}</span>
    <span class="directory-card__open">${related.length ? `${related.length} trámite${related.length === 1 ? '' : 's'} relacionado${related.length === 1 ? '' : 's'}` : 'Ver información y contacto'}<span aria-hidden="true"> →</span></span>
  </button>`;
}

function areaModal(area, book, tramitesById) {
  const contact = contactFor(area, book);
  const contacts = contact ? [contact] : book.seats;
  const lead = contact ? '' : 'Consultá en los edificios municipales';
  const related = (area.tramites || []).map(id => tramitesById.get(id)).filter(Boolean);
  const relatedHtml = related.length
    ? `<div><h3>Trámites relacionados</h3><ul class="directory-modal__related">${related.map(item => `<li><a href="${esc(tramiteHref(item))}"${tramiteLinkAttrs(item)}>${esc(item.nombre)}</a></li>`).join('')}</ul></div>`
    : '';
  return `<div class="directory-modal">
    <span class="directory-card__type">Área municipal</span>
    ${relatedHtml}
    ${contactDetails(contacts, lead)}
  </div>`;
}

function render(areas, book, tramitesById, query = '') {
  const term = normalize(query.trim());
  const items = areas.filter(area => {
    const contact = contactFor(area, book);
    const contactSources = contact ? [contact] : book.seats;
    const text = normalize([
      area.nombre,
      area.contacto,
      ...contactSources.flatMap(item => [item.direccion, item.horario, item.email, ...(item.telefonos || []).map(phone => phone.mostrar)])
    ].join(' '));
    return !term || text.includes(term);
  });

  results.innerHTML = items.length
    ? `<section class="directory-group" aria-labelledby="directory-areas-title">
        <header class="directory-group__head"><h2 id="directory-areas-title">Áreas municipales</h2><p>${items.length} ${items.length === 1 ? 'área' : 'áreas'}</p></header>
        <div class="directory-grid">${items.map(area => renderArea(area, book, tramitesById)).join('')}</div>
      </section>`
    : '';
  results.removeAttribute('aria-busy');
  count.textContent = `${items.length} ${items.length === 1 ? 'resultado' : 'resultados'}`;
  empty.hidden = items.length > 0;

  results.onclick = event => {
    const button = event.target.closest('[data-area-id]');
    if (!button) return;
    const area = areas.find(item => item.id === button.dataset.areaId);
    if (area) openModal({ title: area.nombre, html: areaModal(area, book, tramitesById) });
  };
}

try {
  const [areaData, tramiteData, phoneData] = await Promise.all([
    fetchJSON(new URL('data/areas.json', ROOT)),
    fetchJSON(new URL('data/tramites.json', ROOT)),
    fetchJSON(new URL('data/telefonos.json', ROOT))
  ]);
  if (!Array.isArray(areaData.areas) || !Array.isArray(tramiteData.tramites)) throw new Error('El directorio no tiene el formato esperado.');
  const book = phoneBook(phoneData);
  const tramitesById = new Map(tramiteData.tramites.map(item => [item.id, item]));
  search.addEventListener('input', () => render(areaData.areas, book, tramitesById, search.value));
  render(areaData.areas, book, tramitesById, search.value);
} catch (error) {
  console.error('No se pudo cargar el directorio de áreas.', error);
  results.innerHTML = '<div class="alert alert--danger" role="alert">No pudimos cargar el directorio. Probá recargar la página.</div>';
  results.removeAttribute('aria-busy');
  search.disabled = true;
}
