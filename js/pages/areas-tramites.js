import { $, esc, fetchJSON } from '../core/utils.js';
import { openModal } from '../core/ui.js';

const ROOT = new URL('../../', import.meta.url);
const results = $('#directory-results');
const search = $('#directory-search');
const count = $('#directory-count');
const empty = $('#directory-empty');
const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-AR');
const params = new URLSearchParams(location.search);
let selectedType = ['area', 'tramite'].includes(params.get('tipo')) ? params.get('tipo') : 'todo';

const PHONE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.1 4.2 9.7 7a1.5 1.5 0 0 1 .1 1.9l-1.2 1.6a14 14 0 0 0 4.9 4.9l1.6-1.2a1.5 1.5 0 0 1 1.9.1l2.8 2.6a1.5 1.5 0 0 1 .2 2 2.8 2.8 0 0 1-2.5 1.3A15.5 15.5 0 0 1 3.8 6.7a2.8 2.8 0 0 1 1.3-2.5 1.5 1.5 0 0 1 2 .1z"/></svg>';

function phoneBook(data) {
  const byName = new Map();
  for (const category of data.categorias || []) {
    for (const contact of category.contactos || []) byName.set(normalize(contact.nombre), contact);
  }
  const seats = (data.categorias || []).find(category => category.id === 'municipalidad')?.contactos || [];
  return { byName, seats };
}

function contactDetails(contacts, lead = '') {
  if (!contacts.length) return '';
  const uniqueContacts = [...new Map(contacts.map(contact => [
    [contact.direccion, (contact.telefonos || []).map(phone => phone.tel).sort().join(','), contact.horario, contact.email].join('|'),
    contact
  ])).values()];
  const rows = uniqueContacts.map(contact => {
    const phones = (contact.telefonos || []).map(phone => `<a class="directory-card__phone" href="tel:${esc(phone.tel)}" aria-label="Llamar al ${esc(phone.mostrar)}">${PHONE_ICON}<span>${esc(phone.mostrar)}</span></a>`).join('');
    const extras = [
      contact.horario ? esc(contact.horario) : '',
      contact.email ? `<a href="mailto:${esc(contact.email)}">${esc(contact.email)}</a>` : ''
    ].filter(Boolean).map(value => `<span>${value}</span>`).join('');
    return `<div class="directory-card__contact-item">${uniqueContacts.length > 1 ? `<strong>${esc(contact.nombre)}</strong>` : ''}${contact.direccion ? `<p class="directory-card__location">${esc(contact.direccion)}</p>` : ''}${phones ? `<div class="directory-card__phones">${phones}</div>` : ''}${extras ? `<div class="directory-card__extra">${extras}</div>` : ''}</div>`;
  }).join('');
  return `<div class="directory-card__contact">${lead ? `<p class="directory-card__location">${esc(lead)}</p>` : ''}${rows}</div>`;
}

function renderArea(area, book, procedureNames) {
  const contact = area.contacto ? book.byName.get(normalize(area.contacto)) : null;
  const related = (area.tramites || []).map(id => procedureNames.get(id)).filter(Boolean);
  const subtitle = contact?.direccion || 'Consultá en los edificios municipales';
  return `<button class="directory-card directory-card--button" type="button" data-entry-type="area" data-entry-id="${esc(area.id)}" aria-haspopup="dialog">
    <span class="directory-card__top"><span class="directory-card__title">${esc(area.nombre)}</span><span class="directory-card__type">Área</span></span>
    <span class="directory-card__summary">${esc(subtitle)}</span>
    <span class="directory-card__open">${related.length ? `${related.length} trámite${related.length === 1 ? '' : 's'} relacionado${related.length === 1 ? '' : 's'}` : 'Ver información y contacto'}<span aria-hidden="true"> →</span></span>
  </button>`;
}

function renderTramite(tramite, areasById, book) {
  const areaNames = (tramite.areaIds || []).map(id => areasById.get(id)?.nombre).filter(Boolean);
  const subtitle = areaNames.length ? `Área${areaNames.length > 1 ? 's' : ''}: ${areaNames.join(' · ')}` : 'Orientación en los edificios municipales';
  if (tramite.externo) return `<a class="directory-card directory-card--link" href="${esc(tramite.href)}" target="_blank" rel="noopener noreferrer">
    <span class="directory-card__top"><span class="directory-card__title">${esc(tramite.nombre)}</span><span class="directory-card__type directory-card__type--tramite">Trámite</span></span>
    <span class="directory-card__summary">${esc(tramite.descripcion)}</span>
    <span class="directory-card__open">Gestionar en el portal municipal<span aria-hidden="true"> ↗</span><span class="sr-only"> (se abre en una pestaña nueva)</span></span>
  </a>`;
  if (tramite.href) return `<a class="directory-card directory-card--link" href="${esc(tramite.href)}">
    <span class="directory-card__top"><span class="directory-card__title">${esc(tramite.nombre)}</span><span class="directory-card__type directory-card__type--tramite">Servicio</span></span>
    <span class="directory-card__summary">${esc(tramite.descripcion)}</span>
    <span class="directory-card__open">Ver horarios e información<span aria-hidden="true"> →</span></span>
  </a>`;
  return `<button class="directory-card directory-card--button" type="button" data-entry-type="tramite" data-entry-id="${esc(tramite.id)}" aria-haspopup="dialog">
    <span class="directory-card__top"><span class="directory-card__title">${esc(tramite.nombre)}</span><span class="directory-card__type directory-card__type--tramite">Trámite</span></span>
    <span class="directory-card__summary">${esc(tramite.descripcion)}</span>
    <span class="directory-card__open">${esc(subtitle)}<span aria-hidden="true"> →</span></span>
  </button>`;
}

function areaModal(area, book, procedureNames) {
  const contact = area.contacto ? book.byName.get(normalize(area.contacto)) : null;
  const contacts = contact ? [contact] : book.seats;
  const lead = contact ? '' : 'Consultá en los edificios municipales';
  const related = (area.tramites || []).map(id => procedureNames.get(id)).filter(Boolean);
  return `<div class="directory-modal">
    <span class="directory-card__type">Área municipal</span>
    ${related.length ? `<div><h3>Trámites relacionados</h3><ul class="directory-modal__related">${related.map(item => `<li>${esc(item.nombre)}</li>`).join('')}</ul></div>` : ''}
    ${contactDetails(contacts, lead)}
  </div>`;
}

function tramiteModal(tramite, areasById, book) {
  const relatedAreas = (tramite.areaIds || []).map(id => areasById.get(id)).filter(Boolean);
  const contacts = tramite.contactoSedes
    ? book.seats
    : relatedAreas.map(area => area.contacto && book.byName.get(normalize(area.contacto))).filter(Boolean);
  const contactLead = tramite.contactoSedes ? 'Para consultar dónde corresponde gestionarlo:' : '';
  return `<div class="directory-modal">
    <span class="directory-card__type directory-card__type--tramite">Información de trámite</span>
    <p class="directory-card__description">${esc(tramite.descripcion)}</p>
    ${relatedAreas.length ? `<div><h3>Área${relatedAreas.length > 1 ? 's' : ''} de referencia</h3><ul class="directory-modal__related">${relatedAreas.map(area => `<li>${esc(area.nombre)}</li>`).join('')}</ul></div>` : ''}
    ${contactDetails(contacts, contactLead)}
    <p class="directory-modal__note">Esta página ofrece información y contacto; no inicia ni completa trámites online.</p>
  </div>`;
}

function render(data, phones, query = '') {
  const term = normalize(query.trim());
  const procedureNames = new Map(data.tramites.map(item => [item.id, item]));
  const areasById = new Map(data.areas.map(item => [item.id, item]));
  const areaItems = selectedType === 'tramite' ? [] : data.areas.filter(area => {
    const contact = area.contacto ? phones.byName.get(normalize(area.contacto)) : null;
    const text = normalize([area.nombre, area.contacto, ...(contact ? [contact.direccion, contact.horario, contact.email, ...(contact.telefonos || []).map(phone => phone.mostrar)] : phones.seats.flatMap(seat => [seat.direccion, ...(seat.telefonos || []).map(phone => phone.mostrar)]))].join(' '));
    return !term || text.includes(term);
  });
  const procedureItems = selectedType === 'area' ? [] : data.tramites.filter(item => {
    const related = (item.areaIds || []).map(id => areasById.get(id)?.nombre || '').join(' ');
    const contacts = item.contactoSedes ? phones.seats : (item.areaIds || []).map(id => areasById.get(id)?.contacto).filter(Boolean).map(name => phones.byName.get(normalize(name))).filter(Boolean);
    const contactText = contacts.flatMap(contact => [contact.direccion, contact.horario, contact.email, ...(contact.telefonos || []).map(phone => phone.mostrar)]).join(' ');
    return !term || normalize([item.nombre, item.descripcion, related, contactText].join(' ')).includes(term);
  });

  const areaSection = areaItems.length ? `<section class="directory-group" aria-labelledby="directory-areas-title">
    <header class="directory-group__head"><h2 id="directory-areas-title">Áreas municipales</h2><p>${areaItems.length} ${areaItems.length === 1 ? 'área' : 'áreas'}</p></header>
    <div class="directory-grid">${areaItems.map(area => renderArea(area, phones, procedureNames)).join('')}</div>
  </section>` : '';
  const procedureSection = procedureItems.length ? `<section class="directory-group" aria-labelledby="directory-procedures-title">
    <header class="directory-group__head"><h2 id="directory-procedures-title">Trámites y gestiones</h2><p>${procedureItems.length} ${procedureItems.length === 1 ? 'gestión' : 'gestiones'}</p></header>
    <div class="directory-grid">${procedureItems.map(item => renderTramite(item, areasById, phones)).join('')}</div>
  </section>` : '';

  results.innerHTML = areaSection + procedureSection;
  results.removeAttribute('aria-busy');
  const total = areaItems.length + procedureItems.length;
  count.textContent = `${total} ${total === 1 ? 'resultado' : 'resultados'}`;
  empty.hidden = total > 0;

  results.onclick = event => {
    const button = event.target.closest('[data-entry-type][data-entry-id]');
    if (!button) return;
    if (button.dataset.entryType === 'area') {
      const area = areasById.get(button.dataset.entryId);
      if (area) openModal({ title: area.nombre, html: areaModal(area, phones, procedureNames) });
      return;
    }
    const tramite = procedureNames.get(button.dataset.entryId);
    if (tramite) openModal({ title: tramite.nombre, html: tramiteModal(tramite, areasById, phones) });
  };
}

try {
  const [catalog, phoneData] = await Promise.all([
    fetchJSON(new URL('data/areas-tramites.json', ROOT)),
    fetchJSON(new URL('data/telefonos.json', ROOT))
  ]);
  if (!Array.isArray(catalog.areas) || !Array.isArray(catalog.tramites)) throw new Error('El directorio no tiene el formato esperado.');
  const phones = phoneBook(phoneData);
  document.querySelectorAll('[data-filter]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.filter === selectedType));
    button.addEventListener('click', () => {
      selectedType = button.dataset.filter;
      document.querySelectorAll('[data-filter]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      render(catalog, phones, search.value);
    });
  });
  search.addEventListener('input', () => render(catalog, phones, search.value));
  render(catalog, phones, search.value);
} catch (error) {
  console.error('No se pudo cargar el directorio de áreas y trámites.', error);
  results.innerHTML = '<div class="alert alert--danger" role="alert">No pudimos cargar el directorio. Probá recargar la página.</div>';
  results.removeAttribute('aria-busy');
  search.disabled = true;
  document.querySelectorAll('[data-filter]').forEach(button => { button.disabled = true; });
}
