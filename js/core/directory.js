import { esc } from './utils.js';

export const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-AR');

const PHONE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.1 4.2 9.7 7a1.5 1.5 0 0 1 .1 1.9l-1.2 1.6a14 14 0 0 0 4.9 4.9l1.6-1.2a1.5 1.5 0 0 1 1.9.1l2.8 2.6a1.5 1.5 0 0 1 .2 2 2.8 2.8 0 0 1-2.5 1.3A15.5 15.5 0 0 1 3.8 6.7a2.8 2.8 0 0 1 1.3-2.5 1.5 1.5 0 0 1 2 .1z"/></svg>';

/** Agenda de teléfonos indexada por nombre, más las sedes municipales. */
export function phoneBook(data) {
  const byName = new Map();
  for (const category of data.categorias || []) {
    for (const contact of category.contactos || []) byName.set(normalize(contact.nombre), contact);
  }
  const seats = (data.categorias || []).find(category => category.id === 'municipalidad')?.contactos || [];
  return { byName, seats };
}

/** Bloque HTML con dirección, teléfonos, horario y correo de uno o más contactos. */
export function contactDetails(contacts, lead = '') {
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

/** Los trámites "externos" van directo al portal; el resto abre su página de detalle. */
export const tramiteHref = tramite => tramite.externo ? tramite.href : `tramite.html?id=${encodeURIComponent(tramite.id)}`;
export const tramiteLinkAttrs = tramite => tramite.externo ? ' target="_blank" rel="noopener noreferrer"' : '';
export const NEW_TAB_NOTE = '<span class="sr-only"> (se abre en una pestaña nueva)</span>';
