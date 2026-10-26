import { $, esc, withTodo, fetchJSON } from '../core/utils.js';
import { comingSoon } from '../core/ui.js';
import { renderClima } from '../modules/clima.js';

const ROOT = new URL('../../', import.meta.url);
const u = p => new URL(p, ROOT).href;
const fmt = (d, o) => new Intl.DateTimeFormat('es-AR', o).format(d);
const hasTodo = s => /--!>/.test(s);
const err = (what) => `<div class="alert alert--danger" role="alert">No pudimos cargar ${what}. Recargá la página para intentar de nuevo.</div>`;

/* ---- Farmacia de turno ---- */
function renderFarmacia(el, f) {
  const q = hasTodo(f.direccion) ? 'farmacia Laborde Córdoba' : `${f.direccion} Laborde Córdoba Argentina`;
  el.innerHTML = `
    <h3>${withTodo(f.nombre)}</h3>
    <p class="farmacia__datos"><svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0z"/><circle cx="12" cy="10" r="2.5"/></svg>${withTodo(f.direccion)}<br><svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>${withTodo(f.hasta)}<br><svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7.1 4.2 9.7 7a1.5 1.5 0 0 1 .1 1.9l-1.2 1.6a14 14 0 0 0 4.9 4.9l1.6-1.2a1.5 1.5 0 0 1 1.9.1l2.8 2.6a1.5 1.5 0 0 1 .2 2 2.8 2.8 0 0 1-2.5 1.3A15.5 15.5 0 0 1 3.8 6.7a2.8 2.8 0 0 1 1.3-2.5 1.5 1.5 0 0 1 2 .1z"/></svg>${withTodo(f.telefono)}</p>
    <div class="card__actions cluster">
      <a class="btn btn--primary btn--sm" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}">Cómo llegar<span class="sr-only"> (se abre en otra pestaña)</span></a>
      ${f.tel ? `<a class="btn btn--ghost btn--sm" href="tel:${esc(f.tel)}">Llamar</a>` : ''}
    </div>`;
}

/* ---- Qué hay hoy ---- */
const isoDay = d => d.toLocaleDateString('sv-SE');
function eventoDia(e) {
  if (e.fecha) return e.fecha;
  const d = new Date(); d.setDate(d.getDate() + (e.offset || 0)); return isoDay(d);
}
function renderHoy(el, eventos) {
  const hoy = eventos.filter(e => eventoDia(e) === isoDay(new Date())).sort((a, b) => a.hora.localeCompare(b.hora));
  el.innerHTML = hoy.length
    ? `<ul class="hoy-lista">${hoy.map(e => `<li><strong class="hoy-hora">${esc(e.hora)}</strong><span>${esc(e.titulo)}<small>${withTodo(e.lugar)}</small></span></li>`).join('')}</ul>`
    : '<p class="empty">Hoy no hay actividades cargadas. Mirá lo que viene en la agenda.</p>';
  el.insertAdjacentHTML('beforeend', `<div class="card__actions"><a class="btn btn--ghost btn--sm" href="${u('agenda.html')}">Ver toda la agenda</a></div>`);
}

/* ---- Avisos ---- */
function renderAvisos(el, avisos) {
  el.innerHTML = avisos.length
    ? `<ul class="avisos">${avisos.map(a => `<li class="aviso aviso--${esc(a.nivel)}"><strong>${esc(a.titulo)}</strong><span>${withTodo(a.detalle)}</span></li>`).join('')}</ul>`
    : '<p class="empty">No hay avisos vigentes.</p>';
}

/* ---- Noticias ---- */
const media = n => n.imagen
  ? `<img class="card__media" src="${u('assets/img/noticias/' + n.imagen)}" alt="" loading="lazy">`
  : '<div class="card__media ph" aria-hidden="true"></div>';
const meta = n => `<p class="news__meta"><span class="badge">${esc(n.categoria)}</span> <time datetime="${esc(n.fecha)}">${fmt(new Date(n.fecha + 'T12:00'), { day: 'numeric', month: 'long', year: 'numeric' })}</time></p>`;
function renderNoticias(el, list) {
  const main = list.find(n => n.destacada) || list[0];
  const rest = list.filter(n => n !== main).sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 3);
  const link = n => u(`noticias.html#n${n.id}`);
  el.innerHTML = `
    <a class="card news-main" href="${link(main)}">${media(main)}${meta(main)}<h3>${esc(main.titulo)}</h3><p>${withTodo(main.resumen)}</p></a>
    <div class="news-side">${rest.map(n => `<a class="card news-item" href="${link(n)}">${meta(n)}<h3>${esc(n.titulo)}</h3></a>`).join('')}</div>`;
}

/* ---- Arranque ---- */
async function load(sel, url, render, what) {
  const el = $(sel);
  try { render(el, await fetchJSON(u(url))); el.removeAttribute('aria-busy'); }
  catch (e) { console.error(e); el.innerHTML = err(what); }
}
$('#hoy-fecha').textContent = fmt(new Date(), { weekday: 'long', day: 'numeric', month: 'long' });
renderClima($('#hoy-clima'));
const hoyData = fetchJSON(u('data/hoy.json'));
hoyData.then(d => { renderFarmacia($('#hoy-farmacia'), d.farmacia); renderAvisos($('#hoy-avisos'), d.avisos); })
  .catch(e => { console.error(e); ['#hoy-farmacia', '#hoy-avisos'].forEach(s => $(s).innerHTML = err('esta información')); });
load('#hoy-eventos', 'data/eventos.json', (el, d) => renderHoy(el, d.eventos), 'las actividades');
load('#home-noticias', 'data/noticias.json', (el, d) => renderNoticias(el, d.noticias), 'las noticias');

document.addEventListener('click', e => {
  const b = e.target.closest('[data-soon]');
  if (b) { e.preventDefault(); comingSoon(b.dataset.soon); }
});
