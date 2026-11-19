import { $, esc, fetchJSON } from '../core/utils.js';

const ROOT = new URL('../../', import.meta.url);
const dateTime = value => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('es-AR', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Argentina/Cordoba'
  }).format(date);
};
const empty = (title, message) => `<div class="empty"><h3>${esc(title)}</h3><p>${esc(message)}</p></div>`;
const error = '<div class="alert alert--danger" role="alert">No se pudo actualizar el banco de medicamentos. Recargá la página para volver a intentar.</div>';

function renderProducts(items) {
  const container = $('#medicamentos-lista');
  const available = items.filter(item => item.disponible === true ||
    (Number.isInteger(Number(item.cantidad)) && Number(item.cantidad) > 0));
  container.innerHTML = available.length ? available.map(item => `
    <article class="card community-card medicamento-card">
      <p class="community-card__meta"><span class="badge badge--online">Disponible</span></p>
      <h3>${esc(item.nombre)}</h3>
      <p class="medicamento-card__presentation">${esc(item.presentacion)}</p>
    </article>`).join('') : empty('No hay medicamentos disponibles publicados', 'La disponibilidad puede cambiar. Consultá nuevamente más tarde con el Hospital.');
  container.removeAttribute('aria-busy');
}

let hasLoaded = false;
async function fetchMedicineBank() {
  try { return await fetchJSON(new URL('api/content.php?area=medicamentos', ROOT)); }
  catch (cause) {
    const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    if (localHost) return fetchJSON(new URL('data/medicamentos.json', ROOT));
    throw cause;
  }
}
async function refresh() {
  const status = $('#medicamentos-actualizado');
  try {
    const data = await fetchMedicineBank();
    renderProducts(Array.isArray(data.productos) ? data.productos : []);
    status.textContent = `Actualizado: ${dateTime(new Date().toISOString())}. Se renueva automáticamente cada minuto.`;
    hasLoaded = true;
  } catch (cause) {
    console.error('No se pudo consultar el banco de medicamentos.', cause);
    if (!hasLoaded) {
      $('#medicamentos-lista').innerHTML = error;
      $('#medicamentos-lista').removeAttribute('aria-busy');
    }
    status.textContent = 'No se pudo actualizar. Se volverá a intentar automáticamente.';
  }
}

refresh();
window.setInterval(refresh, 60_000);
