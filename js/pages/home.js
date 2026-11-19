import { $, esc, withTodo, fetchPublicContent, initReveal, isMunicipalNews } from '../core/utils.js';
import { comingSoon } from '../core/ui.js';
import { renderClima } from '../modules/clima.js';

const ROOT = new URL('../../', import.meta.url);
const u = p => new URL(p, ROOT).href;
const fmt = (d, o) => new Intl.DateTimeFormat('es-AR', { ...o, timeZone: 'America/Argentina/Cordoba' }).format(d);
const hasTodo = s => /--!>/.test(s);
const err = (what) => `<div class="alert alert--danger" role="alert">No pudimos cargar ${what}. Recargá la página para intentar de nuevo.</div>`;

/* ---- Farmacia de turno ---- */
const pharmacyTimer = new WeakMap();
function renderFarmacia(el, content) {
  clearTimeout(pharmacyTimer.get(el));
  const pharmacies = Array.isArray(content.farmacias) ? content.farmacias : [];
  const shifts = Array.isArray(content.turnos_farmacia) ? content.turnos_farmacia : [];
  const cordobaParts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Argentina/Cordoba', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
  const parts = Object.fromEntries(cordobaParts.map(p => [p.type, p.value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const startDate = Number(parts.hour) < 8 ? new Date(Date.parse(`${today}T12:00:00Z`) - 86400000).toISOString().slice(0, 10) : today;
  const shift = shifts.find(t => t.fecha === startDate);
  const f = shift ? pharmacies.find(x => Number(x.id) === Number(shift.farmacia_id)) : (pharmacies.length || shifts.length ? null : content.farmacia);
  if (!f) {
    el.innerHTML = '<p class="empty">No hay una farmacia asignada para este turno. Consultá nuevamente más adelante.</p>';
    pharmacyTimer.set(el, setTimeout(() => renderFarmacia(el, content), 60000));
    return;
  }
  const fallbackUntil = content.farmacia?.hasta || 'Horario a confirmar';
  const until = shift ? (Number(parts.hour) < 8 ? `Hoy a las 8:00` : `Mañana a las 8:00`) : fallbackUntil;
  const q = hasTodo(f.direccion || '') ? 'farmacia Laborde Córdoba' : `${f.direccion} Laborde Córdoba Argentina`;
  el.innerHTML = `
    <p class="farmacia__nombre">${withTodo(f.nombre || 'Nombre de farmacia a confirmar')}</p>
    <p class="farmacia__datos"><svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0z"/><circle cx="12" cy="10" r="2.5"/></svg>${withTodo(f.direccion || 'Dirección sin cargar')}<br><svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>Turno ${esc(until)}<br><svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7.1 4.2 9.7 7a1.5 1.5 0 0 1 .1 1.9l-1.2 1.6a14 14 0 0 0 4.9 4.9l1.6-1.2a1.5 1.5 0 0 1 1.9.1l2.8 2.6a1.5 1.5 0 0 1 .2 2 2.8 2.8 0 0 1-2.5 1.3A15.5 15.5 0 0 1 3.8 6.7a2.8 2.8 0 0 1 1.3-2.5 1.5 1.5 0 0 1 2 .1z"/></svg>${withTodo(f.telefono || '')}</p>
    <div class="card__actions cluster"><a class="btn btn--primary btn--sm" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}">Cómo llegar<span class="sr-only"> (se abre en otra pestaña)</span></a>${f.tel ? `<a class="btn btn--ghost btn--sm" href="tel:${esc(f.tel)}">Llamar</a>` : ''}</div>`;
  pharmacyTimer.set(el, setTimeout(() => renderFarmacia(el, content), 60000));
}

/* ---- Qué hay hoy ---- */
const isoDay = d => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Argentina/Cordoba', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const value = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
};
function eventoDia(e) {
  if (e.fecha) return e.fecha;
  const [year, month, day] = isoDay(new Date()).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + Number(e.offset || 0))).toISOString().slice(0, 10);
}

const dayNumber = iso => {
  const [year, month, day] = iso.split('-').map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / 86400000);
};
const dayName = (iso, delta) => delta === 0 ? 'Hoy' : delta === 1 ? 'Mañana' :
  new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
const argentinaTime = date => new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Argentina/Cordoba', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
}).format(date);
const homeEventTimers = new WeakMap();
function renderProximas(el, eventos) {
  clearTimeout(homeEventTimers.get(el));
  const now = new Date(), today = isoDay(now), todayNumber = dayNumber(today), nowTime = argentinaTime(now);
  const [nowHour, nowMinute] = nowTime.split(':').map(Number);
  const nowMinutes = nowHour * 60 + nowMinute;
  const proximas = eventos.map(e => {
    const fecha = eventoDia(e);
    const dias = dayNumber(fecha) - todayNumber;
    const [hour, minute] = e.hora.split(':').map(Number);
    return { ...e, fecha, dias, minutosHasta: dias * 1440 + hour * 60 + minute - nowMinutes };
  }).filter(e => e.minutosHasta >= 0 && e.minutosHasta <= 10080)
    .sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora));
  const visibles = proximas.slice(0, 3);
  el.innerHTML = visibles.length
    ? `<ul class="hoy-lista">${visibles.map(e => `<li><span class="hoy-evento__when"><strong>${esc(dayName(e.fecha, e.dias))}</strong><time datetime="${esc(e.fecha)}T${esc(e.hora)}">${esc(e.hora)}</time></span><span class="hoy-evento__info"><strong>${esc(e.titulo)}</strong><small>${withTodo(e.lugar || '')}</small></span></li>`).join('')}</ul>`
    : '<p class="empty">No hay actividades previstas para los próximos 7 días. Consultá nuevamente más adelante.</p>';
  el.insertAdjacentHTML('beforeend', `<div class="card__actions"><a class="btn btn--ghost btn--sm" href="${u('agenda.html')}">Ver agenda completa${proximas.length > visibles.length ? ` (${proximas.length})` : ''}</a></div>`);
  homeEventTimers.set(el, setTimeout(() => renderProximas(el, eventos), 60000));
}

/* ---- Avisos ---- */
const avisoExpiryTimers = new WeakMap();
function renderAvisos(el, avisos) {
  clearTimeout(avisoExpiryTimers.get(el));
  const now = Date.now();
  const vigentes = avisos.filter(a => !a.vence_en || Date.parse(a.vence_en) > now);
  el.innerHTML = vigentes.length
    ? `<ul class="avisos">${vigentes.map(a => `<li class="aviso aviso--${esc(a.nivel)}"><strong>${esc(a.titulo)}</strong><span>${withTodo(a.detalle)}</span></li>`).join('')}</ul>`
    : '<p class="empty">No hay avisos vigentes.</p>';
  const vencimiento = avisos.map(a => Date.parse(a.vence_en || '')).filter(t => Number.isFinite(t) && t > now).sort((a, b) => a - b)[0];
  if (vencimiento) avisoExpiryTimers.set(el, setTimeout(() => renderAvisos(el, avisos), Math.min(vencimiento - now + 250, 2147480000)));
}

/* ---- Noticias ---- */
const media = n => n.imagen
  ? `<img class="card__media" src="${u('assets/img/noticias/' + n.imagen.split('/').map(encodeURIComponent).join('/'))}" alt="${esc(n.titulo)}" loading="lazy">`
  : '<div class="card__media ph" aria-hidden="true"></div>';
const meta = n => `<p class="news__meta"><span class="badge">Municipales</span> <time datetime="${esc(n.fecha)}">${fmt(new Date(n.fecha + 'T12:00'), { day: 'numeric', month: 'long', year: 'numeric' })}</time></p>`;
function renderNoticias(el, list) {
  const ordered = list.filter(isMunicipalNews).sort((a, b) => b.fecha.localeCompare(a.fecha));
  if (!ordered.length) { el.innerHTML = '<p class="empty">Todavía no hay noticias municipales publicadas.</p>'; return; }
  const [main, ...rest] = ordered;
  const link = n => u(`noticias.html?noticia=${encodeURIComponent(n.id)}`);
  el.innerHTML = `
    <a class="card news-main" href="${link(main)}">${media(main)}${meta(main)}<h3>${esc(main.titulo)}</h3><p>${withTodo(main.resumen)}</p><span class="text-link">Leer noticia completa <span aria-hidden="true">→</span></span></a>
    <div class="news-side">${rest.slice(0, 2).map((n, index) => `<a class="card news-item" href="${link(n)}">${media(n)}${meta(n)}<h3>${esc(n.titulo)}</h3>${index === 0 ? `<p>${withTodo(n.resumen)}</p>` : ''}<span class="text-link">Leer noticia completa <span aria-hidden="true">→</span></span></a>`).join('')}</div>`;
  const mainCard = el.querySelector('.news-main');
  const side = el.querySelector('.news-side');
  const desktop = matchMedia('(min-width: 56rem)');
  const hasTwoSideCards = side.children.length === 2;
  side.classList.toggle('news-side--two', hasTwoSideCards);
  const syncSideHeight = () => {
    side.style.height = desktop.matches && hasTwoSideCards ? `${mainCard.getBoundingClientRect().height}px` : '';
  };
  syncSideHeight();
  if ('ResizeObserver' in window) new ResizeObserver(syncSideHeight).observe(mainCard);
  else addEventListener('resize', syncSideHeight);
  if (desktop.addEventListener) desktop.addEventListener('change', syncSideHeight);
  else if (desktop.addListener) desktop.addListener(syncSideHeight);
  el.querySelectorAll('.card').forEach(card => card.classList.add('reveal'));
  initReveal();
}

/* ---- Arranque ---- */
async function load(sel, area, render, what) {
  const el = $(sel);
  try { render(el, await fetchPublicContent(area, ROOT)); el.removeAttribute('aria-busy'); }
  catch (e) { console.error(e); el.innerHTML = err(what); }
}
$('#hoy-fecha').textContent = fmt(new Date(), { weekday: 'long', day: 'numeric', month: 'long' });
renderClima($('#hoy-clima'));
const hoyData = fetchPublicContent('hoy', ROOT);
hoyData.then(d => { renderFarmacia($('#hoy-farmacia'), d); renderAvisos($('#hoy-avisos'), d.avisos); })
  .catch(e => { console.error(e); ['#hoy-farmacia', '#hoy-avisos'].forEach(s => $(s).innerHTML = err('esta información')); });
load('#hoy-eventos', 'eventos', (el, d) => renderProximas(el, d.eventos), 'las actividades');
load('#home-noticias', 'noticias', (el, d) => renderNoticias(el, d.noticias), 'las noticias');

/* ---- Emergencias ---- */
fetchPublicContent('site', ROOT).then(site => {
  const el = $('#home-emergencias');
  el.innerHTML = site.emergencias.map(item => {
    const tel = String(item.tel || '').replace(/[^\d+]/g, '');
    return `<li><a href="tel:${esc(tel)}"><span>${esc(item.nombre)}</span><strong>${esc(item.tel)}</strong></a></li>`;
  }).join('');
  el.removeAttribute('aria-busy');
}).catch(error => {
  console.error(error);
  const el = $('#home-emergencias');
  el.innerHTML = '<li><a href="telefonos.html">No se pudieron cargar los teléfonos. Consultá el directorio de teléfonos útiles.</a></li>';
  el.removeAttribute('aria-busy');
});

/* ---- Búsqueda local de accesos ---- */
const searchForm = $('#home-search'), searchInput = $('#home-search-input');
const searchStatus = $('#home-search-status'), clearSearch = $('#home-search-clear');
const accessItems = [...document.querySelectorAll('#accesos-lista > li')];
const noResults = $('#accesos-empty');
const normalizeSearch = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');
function filterAccesses() {
  const query = normalizeSearch(searchInput.value.trim());
  $('#accesos-lista').classList.toggle('is-filtered', Boolean(query));
  let visible = 0;
  accessItems.forEach(item => {
    const match = normalizeSearch(item.textContent).includes(query);
    item.hidden = !match;
    if (match) visible++;
  });
  noResults.hidden = visible > 0;
  clearSearch.hidden = !query;
  searchStatus.textContent = query
    ? `${visible} ${visible === 1 ? 'resultado encontrado' : 'resultados encontrados'}.`
    : '';
}
searchInput.addEventListener('input', filterAccesses);
searchForm.addEventListener('submit', event => { event.preventDefault(); filterAccesses(); });
clearSearch.addEventListener('click', event => {
  event.preventDefault();
  searchInput.value = '';
  filterAccesses();
  searchInput.focus();
});
filterAccesses();

document.addEventListener('click', e => {
  const b = e.target.closest('[data-soon]');
  if (b) { e.preventDefault(); comingSoon(b.dataset.soon); }
});
