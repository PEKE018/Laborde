import { $, esc, withTodo, fetchPublicContent } from '../core/utils.js';

const ROOT = new URL('../../', import.meta.url);
const list = $('#agenda-lista');
let eventos = [];
let filtro = 'proximas';

const isoDay = date => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Argentina/Cordoba', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
};
const horaArgentina = date => new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Argentina/Cordoba', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
}).format(date);
const pasada = (evento, hoy, hora) => evento.fecha < hoy || (evento.fecha === hoy && evento.hora < hora);
const fechaLarga = iso => new Intl.DateTimeFormat('es-AR', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
}).format(new Date(`${iso}T12:00:00Z`));

function render() {
  const now = new Date();
  const hoy = isoDay(now), hora = horaArgentina(now);
  const ordered = [...eventos].sort((a, b) => {
    if (filtro === 'todas') {
      const aPast = pasada(a, hoy, hora), bPast = pasada(b, hoy, hora);
      if (aPast !== bPast) return aPast ? 1 : -1;
      return aPast ? (b.fecha + b.hora).localeCompare(a.fecha + a.hora) : (a.fecha + a.hora).localeCompare(b.fecha + b.hora);
    }
    return (a.fecha + a.hora).localeCompare(b.fecha + b.hora);
  });
  const shown = ordered.filter(evento => filtro === 'todas' || (filtro === 'proximas' ? !pasada(evento, hoy, hora) : pasada(evento, hoy, hora)));
  list.innerHTML = shown.length ? shown.map(evento => {
    const [year, month, day] = evento.fecha.split('-').map(Number);
    const fecha = new Date(Date.UTC(year, month - 1, day, 12));
    return `<article class="card agenda-event">
      <div class="agenda-event__date" aria-label="${esc(fechaLarga(evento.fecha))}">
        <span>${esc(new Intl.DateTimeFormat('es-AR', { weekday: 'short', timeZone: 'UTC' }).format(fecha))}</span>
        <strong>${day}</strong>
        <small>${esc(new Intl.DateTimeFormat('es-AR', { month: 'short', timeZone: 'UTC' }).format(fecha))}</small>
      </div>
      <div class="agenda-event__content">
        <p class="agenda-event__meta"><span class="badge">${esc(evento.categoria || 'Comunidad')}</span><time datetime="${esc(evento.fecha)}T${esc(evento.hora)}">${esc(evento.hora)}</time></p>
        <h2>${esc(evento.titulo)}</h2>
        ${evento.lugar ? `<p>${withTodo(evento.lugar)}</p>` : ''}
        ${evento.organiza ? `<p class="agenda-event__organizer">Organiza: ${esc(evento.organiza)}</p>` : ''}
      </div>
    </article>`;
  }).join('') : `<div class="empty"><h2>${filtro === 'pasadas' ? 'No hay actividades anteriores' : 'No hay actividades próximas cargadas'}</h2><p>Cuando se publiquen actividades desde el panel municipal, van a aparecer acá.</p></div>`;
  list.removeAttribute('aria-busy');
}

document.querySelector('.agenda-filters').addEventListener('click', event => {
  const button = event.target.closest('[data-filter]');
  if (!button) return;
  filtro = button.dataset.filter;
  document.querySelectorAll('.agenda-filters [data-filter]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
  render();
});

fetchPublicContent('eventos', ROOT).then(data => {
  eventos = Array.isArray(data.eventos) ? data.eventos.filter(evento => /^\d{4}-\d{2}-\d{2}$/.test(evento.fecha || '') && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(evento.hora || '')) : [];
  render();
}).catch(error => {
  console.error('No se pudo cargar la agenda.', error);
  list.innerHTML = '<div class="alert alert--danger" role="alert">No pudimos cargar la agenda. Recargá la página para volver a intentar.</div>';
  list.removeAttribute('aria-busy');
});
