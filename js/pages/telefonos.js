import { $, esc, fetchJSON } from '../core/utils.js';

const ROOT = new URL('../../', import.meta.url);
const directory = $('#phones-directory');
const search = $('#phones-search');
const count = $('#phones-result-count');
const empty = $('#phones-empty');

const ICONS = {
  municipalidad: '<path d="M3 20h18M5 20V8l7-4 7 4v12M9 20v-6h6v6M8 9h.01M12 9h.01M16 9h.01"/>',
  urgencias: '<path d="M12 3 21 19H3L12 3Z"/><path d="M12 9v4m0 3h.01"/>',
  servicios: '<path d="M4 20V8l8-4 8 4v12M8 20v-5h8v5M8 10h.01M12 10h.01M16 10h.01"/>',
  areas: '<path d="M4 20V8l8-4 8 4v12M8 20v-5h8v5M8 10h.01M12 10h.01M16 10h.01"/>'
};

function contactCard(contact, categoryId) {
  const phones = Array.isArray(contact.telefonos) ? contact.telefonos : [];
  const phoneLinks = phones.map(phone => `
    <a class="phone-card__call" href="tel:${esc(phone.tel)}" aria-label="Llamar a ${esc(contact.nombre)} al ${esc(phone.mostrar)}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.1 4.2 9.7 7a1.5 1.5 0 0 1 .1 1.9l-1.2 1.6a14 14 0 0 0 4.9 4.9l1.6-1.2a1.5 1.5 0 0 1 1.9.1l2.8 2.6a1.5 1.5 0 0 1 .2 2 2.8 2.8 0 0 1-2.5 1.3A15.5 15.5 0 0 1 3.8 6.7a2.8 2.8 0 0 1 1.3-2.5 1.5 1.5 0 0 1 2 .1z"/></svg>
      <span>${esc(phone.mostrar)}</span>
    </a>`).join('');
  const details = [
    contact.direccion ? `<p class="phone-card__detail">${esc(contact.direccion)}</p>` : '',
    contact.horario ? `<p class="phone-card__detail">${esc(contact.horario)}</p>` : '',
    contact.email ? `<a class="phone-card__email" href="mailto:${esc(contact.email)}">${esc(contact.email)}</a>` : ''
  ].join('');
  return `<article class="phone-card${categoryId === 'urgencias' ? ' phone-card--urgent' : ''}">
    <h3>${esc(contact.nombre)}</h3>
    ${details ? `<div class="phone-card__details">${details}</div>` : ''}
    ${phoneLinks ? `<div class="phone-card__calls">${phoneLinks}</div>` : ''}
  </article>`;
}

function render(data, query = '') {
  const term = query.trim().toLocaleLowerCase('es-AR');
  let visibleCount = 0;
  const html = data.categorias.map(category => {
    const contacts = (Array.isArray(category.contactos) ? category.contactos : []).filter(contact => {
      const searchable = [contact.nombre, contact.direccion, contact.horario, contact.email, ...(contact.telefonos || []).flatMap(phone => [phone.mostrar, phone.tel])].filter(Boolean).join(' ').toLocaleLowerCase('es-AR');
      return !term || searchable.includes(term);
    });
    if (!contacts.length) return '';
    visibleCount += contacts.length;
    return `<section class="phones-category" aria-labelledby="phones-${esc(category.id)}">
      <header class="phones-category__head">
        <span class="phones-category__icon" aria-hidden="true"><svg viewBox="0 0 24 24">${ICONS[category.id] || ICONS.areas}</svg></span>
        <div><h2 id="phones-${esc(category.id)}">${esc(category.titulo)}</h2><p>${esc(category.descripcion || '')}</p></div>
      </header>
      <div class="phones-cards">${contacts.map(contact => contactCard(contact, category.id)).join('')}</div>
    </section>`;
  }).join('');
  directory.innerHTML = html;
  directory.removeAttribute('aria-busy');
  empty.hidden = visibleCount > 0;
  count.textContent = term ? `${visibleCount} ${visibleCount === 1 ? 'contacto encontrado' : 'contactos encontrados'}` : `${visibleCount} contactos`;
}

try {
  const data = await fetchJSON(new URL('data/telefonos.json', ROOT));
  if (!Array.isArray(data.categorias)) throw new Error('El directorio no tiene el formato esperado.');
  render(data);
  search.addEventListener('input', () => render(data, search.value));
} catch (error) {
  console.error('No se pudo cargar el directorio de teléfonos.', error);
  directory.innerHTML = '<div class="alert alert--danger" role="alert">No pudimos cargar los teléfonos. Probá recargar la página.</div>';
  directory.removeAttribute('aria-busy');
  search.disabled = true;
}
