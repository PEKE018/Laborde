import { $, esc, fetchPublicContent } from '../core/utils.js';

const ROOT = new URL('../../', import.meta.url);
const list = $('#farmacias-turno-lista');
const isoDay = date => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Argentina/Cordoba', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
};
const argentinaHour = date => Number(new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Argentina/Cordoba', hour: '2-digit', hourCycle: 'h23'
}).format(date));
const effectiveShiftDate = date => {
  const today = isoDay(date);
  return argentinaHour(date) < 8
    ? new Date(Date.parse(`${today}T12:00:00Z`) - 86400000).toISOString().slice(0, 10)
    : today;
};
const validDate = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
const formatDate = value => new Intl.DateTimeFormat('es-AR', {
  weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC'
}).format(new Date(`${value}T12:00:00Z`));
const error = '<div class="alert alert--danger" role="alert">No pudimos cargar las farmacias de turno. Recargá la página para volver a intentar.</div>';
let shifts = [];

function render() {
  const currentDate = effectiveShiftDate(new Date());
  const upcoming = shifts.filter(({ fecha }) => fecha >= currentDate);
  list.innerHTML = upcoming.length ? upcoming.map(({ fecha, farmacia }) => {
    const phone = farmacia.telefono?.trim();
    const tel = farmacia.tel?.replace(/[^\d+]/g, '');
    const isCurrent = fecha === currentDate;
    return `<article class="card farmacia-turno">
      <div class="farmacia-turno__date">
        <span>${isCurrent ? 'En curso' : 'Desde'}</span>
        <time datetime="${esc(fecha)}">${esc(formatDate(fecha))}</time>
        <small>8:00 · hasta las 8:00 del día siguiente</small>
      </div>
      <div class="farmacia-turno__details">
        <h2>${esc(farmacia.nombre)}</h2>
        ${farmacia.direccion ? `<p>${esc(farmacia.direccion)}</p>` : ''}
        ${phone ? `<p>${esc(phone)}</p>` : ''}
        ${tel ? `<a class="btn btn--ghost btn--sm" href="tel:${esc(tel)}">Llamar</a>` : ''}
      </div>
    </article>`;
  }).join('') : '<div class="empty"><h2>No hay turnos asignados</h2><p>Cuando se carguen farmacias de turno desde la administración, sus fechas aparecerán acá.</p></div>';
  list.removeAttribute('aria-busy');
}

fetchPublicContent('hoy', ROOT).then(content => {
  const pharmacies = Array.isArray(content.farmacias) ? content.farmacias : [];
  const byId = new Map(pharmacies.map(pharmacy => [Number(pharmacy.id), pharmacy]));
  shifts = (Array.isArray(content.turnos_farmacia) ? content.turnos_farmacia : [])
    .filter(shift => shift && validDate(shift.fecha))
    .map(shift => ({ fecha: shift.fecha, farmacia: byId.get(Number(shift.farmacia_id)) }))
    .filter(shift => shift.farmacia && typeof shift.farmacia.nombre === 'string' && shift.farmacia.nombre.trim())
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  render();
  window.setInterval(render, 60_000);
}).catch(cause => {
  console.error('No se pudieron cargar las farmacias de turno.', cause);
  list.innerHTML = error;
  list.removeAttribute('aria-busy');
});
