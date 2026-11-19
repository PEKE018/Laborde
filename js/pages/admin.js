import { $, $$, esc, isMunicipalNews, withTodo, store } from '../core/utils.js';
import { toast, openModal } from '../core/ui.js';

/* ==========================================================
   Panel municipal. El servidor valida el acceso por área y
   publica los documentos en MariaDB. Los borradores locales
   quedan separados por usuario.
   ========================================================== */
const ROOT = new URL('../../', import.meta.url);
const u = p => new URL(p, ROOT).href;
let authUser = null, csrfToken = '', serverVersions = {}, adminUsers = [];

async function adminRequest(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (csrfToken && options.method && options.method !== 'GET') headers.set('X-CSRF-Token', csrfToken);
  const response = await fetch(u(path), { ...options, headers, credentials: 'same-origin', cache: 'no-store' });
  let result;
  try { result = await response.json(); } catch { result = {}; }
  if (!response.ok) throw new Error(result.error || `Error del servidor (${response.status}).`);
  return result;
}

const FILES = {
  site:     { label: 'Datos del municipio',  view: 'sitio' },
  hoy:      { label: 'Avisos y farmacia',    view: 'hoy' },
  eventos:  { label: 'Actividades',          view: 'agenda' },
  noticias: { label: 'Noticias',             view: 'noticias' },
  medicamentos: { label: 'Banco de medicamentos', view: 'medicamentos' }
};
const KEY = k => `laborde:admin:${authUser?.id || 'anonymous'}:${k}`;
const state = {}, original = {}, dirty = new Set();
const VIEW_AREA = { hoy: 'hoy', agenda: 'eventos', noticias: 'noticias', sitio: 'site', medicamentos: 'medicamentos' };
const canAccessArea = area => Boolean(authUser?.is_superadmin || authUser?.areas?.[area]);
const allowedFileKeys = () => Object.keys(FILES).filter(canAccessArea);
const normalizeSiteNav = nav => nav.filter(item => item.id !== 'donaciones')
  .map(item => item.id === 'tramites' ? { ...item, id: 'hospital', label: 'Hospital y áreas de salud', href: 'hospital.html' } : item);

const CATEGORIAS = ['Cultura', 'Deportes', 'Comunidad', 'Municipalidad', 'Obras', 'Salud', 'Educación'];
const NEWS_CATEGORIES = [['municipales', 'Municipales']];
const newsCategory = () => 'municipales';
const NIVELES = [['info', 'Informativo'], ['warn', 'Importante (resaltado)']];

/* ---------- Utilidades ---------- */
const fmt = (d, o) => new Intl.DateTimeFormat('es-AR', { ...o, timeZone: 'America/Argentina/Cordoba' }).format(d);
const isoDay = d => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Argentina/Cordoba', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const value = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
};
const hasTodo = s => /--!>/.test(s || '');
const nextId = list => list.reduce((m, x) => Math.max(m, x.id || 0), 0) + 1;
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
function eventoDia(e) {
  if (e.fecha) return e.fecha;
  const [year, month, day] = isoDay(new Date()).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + Number(e.offset || 0))).toISOString().slice(0, 10);
}
function actividadProximaSemana(e, now = new Date()) {
  const today = isoDay(now), date = eventoDia(e);
  const toDays = value => {
    const [year, month, day] = value.split('-').map(Number);
    return Math.floor(Date.UTC(year, month - 1, day) / 86400000);
  };
  const [hour, minute] = fmt(now, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).split(':').map(Number);
  const [eventHour, eventMinute] = (e.hora || '00:00').split(':').map(Number);
  const until = (toDays(date) - toDays(today)) * 1440 + eventHour * 60 + eventMinute - hour * 60 - minute;
  return until >= 0 && until <= 10080;
}
function countTodo(o) {
  if (typeof o === 'string') return (o.match(/--!>/g) || []).length;
  if (Array.isArray(o)) return o.reduce((n, x) => n + countTodo(x), 0);
  if (o && typeof o === 'object') return Object.entries(o).reduce((n, [k, v]) => k === '_nota' ? n : n + countTodo(v), 0);
  return 0;
}
const categorias = () => [...new Set([
  ...CATEGORIAS,
  ...(state.eventos?.eventos || []).map(e => e.categoria),
  ...(state.noticias?.noticias || []).map(n => n.categoria)
].filter(Boolean))];

/* ---------- Borrador y estado ---------- */
function touch(k) {
  dirty.add(k);
  store.set(KEY(k), JSON.stringify(state[k]));
  updateStatus();
}
function updateStatus() {
  const n = dirty.size, btn = $('#btn-publish'), badge = $('#publish-n');
  btn.disabled = !n;
  badge.hidden = !n;
  badge.textContent = n;
  btn.setAttribute('aria-label', n ? `Publicar cambios (${n} ${n === 1 ? 'archivo' : 'archivos'})` : 'Publicar cambios (sin cambios)');
}
function markPublished(keys = [...dirty]) {
  keys.forEach(k => {
    original[k] = JSON.stringify(state[k]);
    store.set(KEY(k), '');
    dirty.delete(k);
  });
  updateStatus();
}
async function discardDraft() {
  dirty.forEach(k => { store.set(KEY(k), ''); state[k] = JSON.parse(original[k]); });
  dirty.clear(); updateStatus(); route(false);
  toast('Se descartaron los cambios', 'info');
}
async function load() {
  for (const k of allowedFileKeys()) {
    const response = await adminRequest(`api/admin/content.php?area=${encodeURIComponent(k)}`);
    let data = response.document;
    if (k === 'noticias') data = { ...data, noticias: Array.isArray(data.noticias) ? data.noticias.filter(isMunicipalNews) : [] };
    if (k === 'site') data = { ...data, nav: Array.isArray(data.nav) ? normalizeSiteNav(data.nav) : [], documentos: Array.isArray(data.documentos) ? data.documentos : [] };
    serverVersions[k] = response.version;
    original[k] = JSON.stringify(data);
    const draft = store.get(KEY(k), '');
    if (draft) {
      try {
        state[k] = JSON.parse(draft);
        if (k === 'noticias') state[k].noticias = Array.isArray(state[k].noticias) ? state[k].noticias.filter(isMunicipalNews) : [];
        if (k === 'site') {
          state[k].nav = Array.isArray(state[k].nav) ? normalizeSiteNav(state[k].nav) : [];
          state[k].documentos = Array.isArray(state[k].documentos) ? state[k].documentos : data.documentos;
        }
        dirty.add(k);
        continue;
      } catch { /* borrador dañado */ }
    }
    state[k] = data;
  }
  if (dirty.size) toast('Recuperamos tus cambios sin publicar', 'info', 4500);
  updateStatus();
}

/* ---------- Formularios y diálogos ---------- */
function fieldHTML(f, prefix = 'f') {
  const id = `${prefix}-${f.name}`, v = f.value ? '';
  if (f.type === 'checkbox') {
    return `<div class="field ${f.wide ? 'span-2' : ''}"><label class="check" for="${id}"><input type="checkbox" id="${id}" name="${f.name}" ${v ? 'checked' : ''}><span>${esc(f.label)}</span></label>${f.hint ? `<span class="hint">${esc(f.hint)}</span>` : ''}</div>`;
  }
  const attrs = `id="${id}" name="${f.name}" class="input" ${f.required ? 'required aria-required="true"' : ''} aria-describedby="e-${id}${f.hint ? ` h-${id}` : ''}"`;
  let ctl;
  if (f.type === 'textarea') ctl = `<textarea ${attrs} rows="${f.rows || 3}">${esc(v)}</textarea>`;
  else if (f.type === 'select') ctl = `<select ${attrs}>${f.options.map(([val, lab]) => `<option value="${esc(val)}" ${val === v ? 'selected' : ''}>${esc(lab)}</option>`).join('')}</select>`;
  else ctl = `<input ${attrs} type="${f.type || 'text'}" value="${esc(v)}" ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} ${f.step != null ? `step="${f.step}"` : ''} ${f.list ? `list="${f.list}"` : ''} ${f.inputmode ? `inputmode="${f.inputmode}"` : ''} ${f.autocomplete ? `autocomplete="${f.autocomplete}"` : 'autocomplete="off"'}>`;
  return `<div class="field ${f.wide ? 'span-2' : ''}"><label for="${id}">${esc(f.label)}${f.required ? '<span aria-hidden="true"> *</span>' : ''}${hasTodo(v) ? '<span class="badge badge--soon">Falta completar</span>' : ''}</label>${ctl}${f.hint ? `<span class="hint" id="h-${id}">${esc(f.hint)}</span>` : ''}<span class="error" id="e-${id}" role="alert"></span></div>`;
}
function readFields(root, fields, prefix = 'f') {
  const out = {}; let first = null;
  for (const f of fields) {
    const el = $(`#${prefix}-${f.name}`, root);
    out[f.name] = f.type === 'checkbox' ? el.checked : f.type === 'number' ? Number(el.value) : el.value.trim();
    const err = $(`#e-${prefix}-${f.name}`, root);
    const badNumber = f.type === 'number' && (!Number.isInteger(out[f.name]) || (f.min != null && out[f.name] < f.min) || (f.max != null && out[f.name] > f.max));
    const bad = (f.required && !el.value.trim()) || badNumber;
    if (bad) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
    if (err) err.textContent = badNumber ? `Ingresá un valor entero entre ${f.min} y ${f.max}.` : bad ? 'Este dato es obligatorio.' : '';
    if (bad && !first) first = el;
  }
  if (first) { first.focus(); return null; }
  return out;
}
function formModal({ title, fields, before = '', submit = 'Guardar', onSave }) {
  const d = openModal({
    title,
    html: `${before}<div class="form-grid">${fields.map(f => fieldHTML(f)).join('')}</div>`,
    actions: [
      { label: 'Cancelar', variant: 'ghost' },
      { label: submit, variant: 'primary', keepOpen: true, onClick: dlg => { const v = readFields(dlg, fields); if (v && onSave(v) !== false) dlg.close(); } }
    ]
  });
  d.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('input:not([type=checkbox])')) { e.preventDefault(); $('[data-action="1"]', d).click(); }
  });
  $('.input', d)?.focus();
  return d;
}
function confirmModal({ title, text, label = 'Eliminar', onOk }) {
  return openModal({
    title, html: `<p>${text}</p>`,
    actions: [{ label: 'Cancelar', variant: 'ghost' }, { label, variant: 'danger', onClick: onOk }]
  });
}
document.addEventListener('focusin', e => { if (e.target.matches?.('.input') && hasTodo(e.target.value)) e.target.select?.(); });

/* ---------- Íconos ---------- */
const ICON = {
  resumen:  '<path d="M4 13h6V4H4zM14 20h6V11h-6zM4 20h6v-4H4zM14 7h6V4h-6z"/>',
  hoy:      '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  agenda:   '<rect x="4" y="5.5" width="16" height="15" rx="2"/><path d="M8 3.5v4M16 3.5v4M4 10h16"/>',
  noticias: '<path d="M5 4.5h14v15H5zM8 8h8M8 11.5h8M8 15h5"/>',
  sitio:    '<path d="M4 20V9l8-5 8 5v11zM9 20v-6h6v6"/>',
  medicamentos: '<path d="m4.9 19.1 14.2-14.2a4 4 0 0 0-5.7-5.7L-.8 12.6a4 4 0 0 0 5.7 5.7z" transform="translate(3 3)"/><path d="m8 16 8-8"/>',
  cuentas: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>'
};
const ico = n => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

/* ==========================================================
   VISTAS
   ========================================================== */
const VIEWS = {
  resumen:  { label: 'Resumen',  title: 'Resumen',                   render: vResumen },
  hoy:      { label: 'Hoy',      title: 'Farmacia y avisos municipales', render: vHoy },
  agenda:   { label: 'Agenda',   title: 'Actividades municipales',   render: vAgenda },
  noticias: { label: 'Noticias', title: 'Noticias y novedades',      render: vNoticias },
  sitio:    { label: 'Municipio', title: 'Datos del municipio',      render: vSitio },
  medicamentos: { label: 'Medicamentos', title: 'Banco de medicamentos', render: vMedicamentos },
  cuentas: { label: 'Cuentas', title: 'Cuentas y permisos', render: vCuentas }
};
let current = 'resumen', agendaFiltro = 'proximos';
let editingNewsId = null;
let newsMediaDraft = { cover: '', images: [], videos: [] };
let newsEditorFields = null;

/* ---- Resumen ---- */
function vResumen() {
  if (!authUser?.is_superadmin) {
    const areas = allowedFileKeys();
    return `
      <p class="adm-lead">Hola, ${esc(authUser?.display_name || '')}. Este panel muestra solamente las áreas asignadas a tu cuenta.</p>
      <section class="card" aria-labelledby="r-areas">
        <h2 id="r-areas">Tus áreas</h2>
        <ul class="pending">${areas.map(k => `<li><a href="#${FILES[k].view}">${ico(FILES[k].view)} ${esc(FILES[k].label)}</a></li>`).join('')}</ul>
      </section>`;
  }
  const now = new Date(), localHour = Number(fmt(now, { hour: '2-digit', hourCycle: 'h23' }));
  const today = isoDay(now), shiftDate = localHour < 8 ? new Date(Date.parse(`${today}T12:00:00Z`) - 86400000).toISOString().slice(0, 10) : today;
  const currentShift = (state.hoy.turnos_farmacia || []).find(t => t.fecha === shiftDate);
  const f = currentShift ? (state.hoy.farmacias || []).find(x => Number(x.id) === Number(currentShift.farmacia_id)) :
    ((state.hoy.farmacias || []).length || (state.hoy.turnos_farmacia || []).length ? null : state.hoy.farmacia);
  const nProximas = state.eventos.eventos.filter(e => actividadProximaSemana(e)).length;
  const pend = Object.entries(FILES).map(([k, x]) => [x.view, x.label, countTodo(state[k])]).filter(p => p[2]);
  const total = pend.reduce((n, p) => n + p[2], 0);
  return `
  <p class="adm-lead">${esc(cap(fmt(new Date(), { weekday: 'long', day: 'numeric', month: 'long' })))}. Desde acá se actualiza lo que ven los vecinos en el sitio.</p>
  <div class="stats">
    <div class="stat"><span class="stat__label">Farmacia de turno</span><span class="stat__value stat__value--txt">${!f || hasTodo(f.nombre) || !f.nombre ? 'Sin asignar' : esc(f.nombre)}</span></div>
    <div class="stat"><span class="stat__label">Avisos vigentes</span><span class="stat__value">${state.hoy.avisos.filter(noticeIsActive).length}</span></div>
    <div class="stat"><span class="stat__label">Actividades próximas</span><span class="stat__value">${nProximas}</span></div>
    <div class="stat"><span class="stat__label">Novedades</span><span class="stat__value">${state.noticias.noticias.length}</span></div>
  </div>
  <div class="grid grid--2">
    <section class="card" aria-labelledby="r-pend">
      <h2 id="r-pend">Datos por completar</h2>
      ${total ? `<p>Hay <strong>${total}</strong> ${total === 1 ? 'dato' : 'datos'} de ejemplo que todavía se ven resaltados en el sitio.</p>
      <ul class="pending">${pend.map(([v, l, n]) => `<li><a href="#${v}">${esc(l)}<span class="badge badge--soon">${n}</span></a></li>`).join('')}</ul>`
      : '<p>No quedan datos de ejemplo. ¡Todo completo!</p>'}
    </section>
    <section class="card" aria-labelledby="r-rap">
      <h2 id="r-rap">Tareas rápidas</h2>
      <a class="btn btn--primary" href="#hoy">Gestionar turnos de farmacia</a>
      <button class="btn btn--ghost" type="button" data-act="new-aviso">Agregar aviso</button>
      <button class="btn btn--ghost" type="button" data-act="new-evento">Agregar actividad</button>
      <button class="btn btn--ghost" type="button" data-act="new-noticia">Publicar novedad</button>
    </section>
  </div>`;
}

const ACCOUNT_AREAS = [
  ['site', 'Datos del municipio'],
  ['hoy', 'Farmacia y avisos municipales'],
  ['eventos', 'Agenda y actividades'],
  ['noticias', 'Noticias'],
  ['medicamentos', 'Banco de medicamentos']
];

function vCuentas() {
  return `
    <div class="adm-head">
      <p class="adm-lead">Creá cuentas individuales y asigná las secciones que puede administrar cada persona.</p>
      <button class="btn btn--primary" type="button" data-act="account-new">Crear cuenta</button>
    </div>
    ${adminUsers.length ? `<ul class="items">${adminUsers.map(user => `
      <li class="item">
        <div class="item__main">
          <strong class="item__title">${esc(user.display_name)}</strong>
          <span class="item__sub">${esc(user.email)}</span>
          <span class="item__meta">${user.is_active ? '<span class="badge">Activa</span>' : '<span class="badge badge--soon">Desactivada</span>'}
            ${user.areas.map(area => `<span class="badge">${esc(ACCOUNT_AREAS.find(([key]) => key === area)?.[1] || area)}</span>`).join('')}
          </span>
        </div>
        <div class="item__actions"><button class="btn btn--ghost btn--sm" type="button" data-act="account-edit" data-id="${user.id}">Editar cuenta</button></div>
      </li>`).join('')}</ul>` : '<div class="card"><p>Todavía no hay cuentas por área. Creá una para dar acceso al equipo.</p></div>'}
    <p class="hint">Las cuentas desactivadas no pueden iniciar sesión. No se pueden gestionar desde acá las cuentas de superadministrador.</p>`;
}

async function refreshAdminUsers() {
  const response = await adminRequest('api/admin/users.php');
  adminUsers = response.users;
}

function editAccount(user = null) {
  const existingAreas = new Set(user?.areas || []);
  const html = `
    <form class="form-grid" data-form="admin-account">
      <div class="field"><label for="account-name">Nombre</label><input class="input" id="account-name" name="display_name" maxlength="120" required value="${esc(user?.display_name || '')}"></div>
      <div class="field"><label for="account-email">Correo</label><input class="input" id="account-email" name="email" type="email" maxlength="190" autocomplete="email" required value="${esc(user?.email || '')}"></div>
      <fieldset class="field span-2"><legend>Áreas asignadas</legend>
        <div class="form-grid">${ACCOUNT_AREAS.map(([area, label]) => `<label class="check" for="account-area-${area}"><input type="checkbox" id="account-area-${area}" name="areas" value="${area}" ${existingAreas.has(area) ? 'checked' : ''}><span>${esc(label)}</span></label>`).join('')}</div>
      </fieldset>
      ${user ? `<label class="check span-2" for="account-active"><input type="checkbox" id="account-active" name="is_active" ${user.is_active ? 'checked' : ''}><span>Cuenta activa</span></label>` : ''}
      <div class="field span-2"><label for="account-password">${user ? 'Nueva contraseña (opcional)' : 'Contraseña inicial'}</label><input class="input" id="account-password" name="password" type="password" minlength="12" maxlength="1024" autocomplete="new-password" ${user ? '' : 'required'}><span class="hint">${user ? 'Dejala en blanco para conservar la contraseña actual.' : 'Debe tener al menos 12 caracteres. Comunicásela a la persona por un canal seguro.'}</span></div>
    </form>`;
  const dialog = openModal({
    title: user ? 'Editar cuenta' : 'Crear cuenta',
    html,
    actions: [
      { label: 'Cancelar', variant: 'ghost' },
      { label: user ? 'Guardar cambios' : 'Crear cuenta', variant: 'primary', keepOpen: true, onClick: async modal => {
        const button = $('[data-action="1"]', modal);
        const form = $('[data-form="admin-account"]', modal);
        if (!form.reportValidity()) return;
        const areas = $$('input[name="areas"]:checked', form).map(input => input.value);
        if (!areas.length) return toast('Seleccioná al menos un área para la cuenta.', 'danger');
        const password = $('#account-password', form).value;
        if (password && password.length < 12) return toast('La contraseña debe tener al menos 12 caracteres.', 'danger');
        const payload = {
          display_name: $('#account-name', form).value.trim(),
          email: $('#account-email', form).value.trim(),
          areas,
          password
        };
        if (user) {
          payload.id = user.id;
          payload.is_active = $('#account-active', form).checked;
        }
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        try {
          await adminRequest('api/admin/users.php', {
            method: user ? 'PATCH' : 'POST',
            body: JSON.stringify(payload)
          });
          await refreshAdminUsers();
          route(false);
          toast(user ? 'Cuenta actualizada' : 'Cuenta creada');
          modal.close();
        } catch (error) {
          toast(error.message || 'No se pudo guardar la cuenta.', 'danger', 5000);
        } finally {
          button.disabled = false;
          button.removeAttribute('aria-busy');
        }
      } }
    ]
  });
  $('.input', dialog)?.focus();
}

/* ---- Hoy: farmacia + avisos ---- */
const noticeIsActive = a => !a.vence_en || Date.parse(a.vence_en) > Date.now();
const farmacias = () => {
  if (!Array.isArray(state.hoy.farmacias)) state.hoy.farmacias = [];
  // Importa visualmente el registro del formato anterior para poder editarlo/archivarlo.
  // Se persiste en MariaDB cuando el usuario publique un cambio desde esta sección.
  const legacy = state.hoy.farmacia;
  if (!state.hoy.farmacias.length && legacy && typeof legacy.nombre === 'string' && legacy.nombre.trim() && !hasTodo(legacy.nombre)) {
    state.hoy.farmacias.push({
      id: 1,
      nombre: legacy.nombre,
      direccion: legacy.direccion || '',
      telefono: legacy.telefono || '',
      tel: legacy.tel || '',
      activa: true
    });
  }
  return state.hoy.farmacias;
};
const turnosFarmacia = () => state.hoy.turnos_farmacia || (state.hoy.turnos_farmacia = []);
const farmFields = f => [
  { name: 'nombre', label: 'Nombre de la farmacia', value: f.nombre, required: true, wide: true },
  { name: 'direccion', label: 'Dirección', value: f.direccion, wide: true },
  { name: 'telefono', label: 'Teléfono (como se muestra)', value: f.telefono, inputmode: 'tel' },
  { name: 'tel', label: 'Teléfono para llamar', value: f.tel, inputmode: 'tel', hint: 'Solo números y código de área. Puede quedar vacío.' },
  { name: 'activa', label: 'Disponible para próximos turnos', value: f.activa !== false, type: 'checkbox', wide: true }
];
const turnoFields = t => [{ name: 'fecha', label: 'Fecha de inicio del turno (desde las 8:00)', value: t.fecha, type: 'date', required: true }, {
  name: 'farmacia_id', label: 'Farmacia asignada', value: String(t.farmacia_id || ''), type: 'select', required: true,
  options: farmacias().filter(f => f.activa !== false || Number(f.id) === Number(t.farmacia_id)).map(f => [String(f.id), `${f.nombre}${f.activa === false ? ' (archivada)' : ''}`])
}];
function editFarmacia(id) {
  const ex = id == null ? null : farmacias().find(f => f.id === id);
  const f = ex || { nombre: '', direccion: '', telefono: '', tel: '', activa: true };
  formModal({ title: ex ? 'Editar farmacia' : 'Agregar farmacia', fields: farmFields(f), onSave: v => {
    if (farmacias().some(x => x !== ex && x.nombre.trim().toLocaleLowerCase('es') === v.nombre.trim().toLocaleLowerCase('es'))) return toast('Ya existe una farmacia con ese nombre.', 'danger');
    const value = { ...v, id: ex?.id || nextId(farmacias()) };
    if (ex) farmacias()[farmacias().indexOf(ex)] = value; else farmacias().push(value);
    touch('hoy'); route(false); toast(ex ? 'Farmacia actualizada' : 'Farmacia agregada');
  }});
}
function editTurno(fecha = '', edit = false) {
  if (!farmacias().some(f => f.activa !== false)) return toast('Agregá o activá una farmacia antes de asignar turnos.', 'danger');
  const ex = edit ? turnosFarmacia().find(t => t.fecha === fecha) : null;
  const t = ex || { fecha: fecha || isoDay(new Date()), farmacia_id: farmacias().find(f => f.activa !== false).id };
  formModal({ title: ex ? 'Cambiar turno' : 'Asignar turno', fields: turnoFields(t), onSave: v => {
    if (turnosFarmacia().some(x => x.fecha === v.fecha && x !== ex)) return toast('Ya hay un turno cargado para esa fecha.', 'danger');
    const value = { fecha: v.fecha, farmacia_id: Number(v.farmacia_id) };
    if (ex) Object.assign(ex, value); else turnosFarmacia().push(value);
    turnosFarmacia().sort((a, b) => a.fecha.localeCompare(b.fecha));
    touch('hoy'); route(false); toast(ex ? 'Turno actualizado' : 'Turno asignado');
  }});
}
function moveTurn(fecha, delta) {
  const future = turnosFarmacia().filter(t => t.fecha >= isoDay(new Date())).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const index = future.findIndex(t => t.fecha === fecha), other = future[index + delta];
  if (index < 0 || !other) return;
  [future[index].farmacia_id, other.farmacia_id] = [other.farmacia_id, future[index].farmacia_id];
  touch('hoy'); route(false);
}
function vHoy() {
  const avisos = state.hoy.avisos;
  const fs = farmacias(), today = isoDay(new Date());
  const shifts = turnosFarmacia().slice().sort((a, b) => a.fecha.localeCompare(b.fecha));
  const pharmacyName = id => fs.find(f => f.id === Number(id))?.nombre || 'Farmacia archivada o inexistente';
  const pharmacyList = fs.length ? `<ul class="items">${fs.map(f => `<li class="item"><div class="item__main"><p class="item__title">${esc(f.nombre)}</p><p class="item__sub">${esc(f.direccion || 'Dirección sin cargar')} · ${esc(f.telefono || 'Sin teléfono')}</p><p class="item__meta"><span class="badge ${f.activa === false ? 'badge--soon' : 'badge--online'}">${f.activa === false ? 'Archivada' : 'Activa'}</span></p></div><div class="item__actions"><button class="btn btn--ghost btn--sm" type="button" data-act="edit-farmacia" data-id="${f.id}">Editar</button></div></li>`).join('')}</ul>` : '<div class="empty"><h3>No hay farmacias cargadas</h3><p>Agregá cada farmacia una sola vez; luego asignala a las fechas que corresponda.</p></div>';
  const shiftList = rows => rows.length ? `<ul class="items">${rows.map(t => `<li class="item"><div class="item__main"><p class="item__title">${esc(fmt(new Date(`${t.fecha}T12:00:00Z`), { weekday: 'long', day: 'numeric', month: 'long' }))} · 8:00</p><p class="item__sub">${esc(pharmacyName(t.farmacia_id))} · hasta las 8:00 del día siguiente</p></div><div class="item__actions">${t.fecha >= today ? `<button class="btn btn--ghost btn--sm" type="button" data-act="move-turn" data-delta="-1" data-date="${esc(t.fecha)}" aria-label="Mover asignación hacia arriba">↑</button><button class="btn btn--ghost btn--sm" type="button" data-act="move-turn" data-delta="1" data-date="${esc(t.fecha)}" aria-label="Mover asignación hacia abajo">↓</button>` : ''}<button class="btn btn--ghost btn--sm" type="button" data-act="edit-turno" data-date="${esc(t.fecha)}">Editar</button></div></li>`).join('')}</ul>` : '<div class="empty"><h3>No hay turnos asignados</h3><p>Cargá las fechas manualmente; cada turno va de las 8:00 a las 8:00 del día siguiente.</p></div>';
  return `
  <section class="adm-block" aria-labelledby="h-farm">
    <div class="adm-head"><div><h2 id="h-farm">Farmacias</h2><p class="adm-lead">Guardá cada farmacia una vez. Archivarla conserva sus turnos anteriores.</p></div><button class="btn btn--primary" type="button" data-act="new-farmacia">Agregar farmacia</button></div>
    ${pharmacyList}
  </section>
  <section class="adm-block" aria-labelledby="h-turnos">
    <div class="adm-head"><div><h2 id="h-turnos">Turnos diarios</h2><p class="adm-lead">Cada fecha empieza a las 8:00. Asigná o corregí turnos; usá las flechas para rotar las farmacias entre fechas futuras.</p></div><button class="btn btn--primary" type="button" data-act="new-turno">Asignar turno</button></div>
    <h3>Próximos</h3>${shiftList(shifts.filter(t => t.fecha >= today))}
    ${shifts.some(t => t.fecha < today) ? `<details><summary>Ver turnos anteriores (${shifts.filter(t => t.fecha < today).length})</summary>${shiftList(shifts.filter(t => t.fecha < today))}</details>` : ''}
  </section>
  <section class="adm-block" aria-labelledby="h-av">
    <div class="adm-head"><h2 id="h-av">Avisos municipales</h2><button class="btn btn--primary" type="button" data-act="new-aviso">Agregar aviso</button></div>
    ${avisos.length ? `<ul class="items">${avisos.map((a, i) => `
      <li class="item item--aviso ${a.nivel === 'warn' ? 'item--warn' : ''}">
        <div class="item__main">
          <p class="item__title">${esc(a.titulo)}</p>
          <p class="item__sub">${withTodo(a.detalle)}</p>
          <p class="item__meta"><span class="badge ${a.vence_en && !noticeIsActive(a) ? 'badge--danger' : a.nivel === 'warn' ? 'badge--soon' : 'badge--presencial'}">${a.vence_en && !noticeIsActive(a) ? 'Vencido' : a.nivel === 'warn' ? 'Importante' : 'Informativo'}</span><span class="badge">${Number(a.duracion_horas || 24)} h</span>${a.vence_en ? `<small>Vence: ${esc(fmt(new Date(a.vence_en), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))}</small>` : ''}</p>
        </div>
        <div class="item__actions">
          <button class="btn btn--ghost btn--sm" type="button" data-act="edit-aviso" data-i="${i}">Editar<span class="sr-only"> ${esc(a.titulo)}</span></button>
          <button class="btn btn--ghost btn--sm" type="button" data-act="del-aviso" data-i="${i}">Eliminar<span class="sr-only"> ${esc(a.titulo)}</span></button>
        </div>
      </li>`).join('')}</ul>`
    : '<div class="empty"><h3>No hay avisos vigentes</h3><p>Los vecinos verán “No hay avisos vigentes” en la portada.</p></div>'}
  </section>`;
}
const AVISO_FIELDS = a => [
  { name: 'titulo', label: 'Título', value: a.titulo, required: true, wide: true },
  { name: 'detalle', label: 'Detalle', value: a.detalle, type: 'textarea', wide: true, hint: 'Fecha, horario y barrios afectados, por ejemplo.' },
  { name: 'duracion_horas', label: 'Vigencia del aviso (horas)', value: a.duracion_horas || 24, type: 'number', min: 1, max: 672, step: 1, required: true, wide: true, hint: 'Entre 1 hora y 28 días. Al vencer, deja de mostrarse y no se entrega si el dispositivo seguía desconectado.' },
  { name: 'nivel', label: 'Importancia', value: a.nivel || 'info', type: 'select', options: NIVELES, wide: true }
];
function editAviso(i) {
  const nuevo = i == null, a = nuevo ? { titulo: '', detalle: '', nivel: 'info', duracion_horas: 24 } : { duracion_horas: 24, ...state.hoy.avisos[i] };
  formModal({
    title: nuevo ? 'Agregar aviso' : 'Editar aviso', fields: AVISO_FIELDS(a),
    onSave: v => {
      if (nuevo) state.hoy.avisos.unshift({ id: nextId(state.hoy.avisos), ...v });
      else state.hoy.avisos[i] = { ...a, ...v };
      touch('hoy'); route(false); toast(nuevo ? 'Aviso agregado' : 'Aviso actualizado');
    }
  });
}

/* ---- Agenda ---- */
const EV_FIELDS = e => [
  { name: 'titulo', label: 'Actividad', value: e.titulo, required: true, wide: true },
  { name: 'fecha', label: 'Fecha', value: e.fecha, type: 'date', required: true },
  { name: 'hora', label: 'Hora', value: e.hora, type: 'time', required: true },
  { name: 'categoria', label: 'Categoría', value: e.categoria, list: 'dl-cat', required: true, hint: 'Elegí una o escribí una nueva.' },
  { name: 'lugar', label: 'Lugar', value: e.lugar },
  { name: 'organiza', label: 'Organiza', value: e.organiza, wide: true }
];
const catList = () => `<datalist id="dl-cat">${categorias().map(c => `<option value="${esc(c)}">`).join('')}</datalist>`;
function vAgenda() {
  const hoy = isoDay(new Date());
  const all = state.eventos.eventos.map(e => ({ e, dia: eventoDia(e) })).sort((a, b) => (a.dia + a.e.hora).localeCompare(b.dia + b.e.hora));
  const list = all.filter(x => agendaFiltro === 'todos' || (agendaFiltro === 'proximos' ? x.dia >= hoy : x.dia < hoy));
  const chip = (k, l) => `<button class="chip" type="button" data-filter="${k}" aria-pressed="${agendaFiltro === k}">${l}</button>`;
  return `
  <div class="adm-head"><p class="adm-lead" style="margin:0">Las actividades con fecha de hoy aparecen en la portada; cargá cada actividad con su fecha y hora reales.</p><button class="btn btn--primary" type="button" data-act="new-evento">Agregar actividad</button></div>
  <div class="chips" role="group" aria-label="Filtrar actividades">${chip('proximos', 'Próximas')}${chip('pasados', 'Pasadas')}${chip('todos', 'Todas')}</div>
  ${list.length ? `<ul class="items">${list.map(({ e, dia }) => {
    const d = new Date(dia + 'T12:00:00Z');
    return `<li class="item item--evento ${dia < hoy ? 'item--past' : ''}">
      <div class="datebox" aria-hidden="true"><strong>${d.getDate()}</strong><small>${fmt(d, { month: 'short' }).replace('.', '')}</small></div>
      <div class="item__main">
        <p class="item__title">${esc(e.titulo)}</p>
        <p class="item__sub">${esc(cap(fmt(d, { weekday: 'long' })))} · ${esc(e.hora)} hs · ${withTodo(e.lugar)}</p>
        <p class="item__meta"><span class="badge">${esc(e.categoria)}</span>${dia === hoy ? '<span class="badge badge--online">Hoy</span>' : ''}${e.offset != null && !e.fecha ? '<span class="badge badge--accent">Ejemplo</span>' : ''}</p>
      </div>
      <div class="item__actions">
        <button class="btn btn--ghost btn--sm" type="button" data-act="edit-evento" data-id="${e.id}">Editar<span class="sr-only"> ${esc(e.titulo)}</span></button>
        <button class="btn btn--ghost btn--sm" type="button" data-act="del-evento" data-id="${e.id}">Eliminar<span class="sr-only"> ${esc(e.titulo)}</span></button>
      </div></li>`;
  }).join('')}</ul>`
  : `<div class="empty"><h3>No hay actividades ${agendaFiltro === 'pasados' ? 'pasadas' : 'próximas'}</h3><p>Agregá la primera con el botón de arriba.</p></div>`}`;
}
function editEvento(id) {
  const nuevo = id == null, ex = nuevo ? null : state.eventos.eventos.find(e => e.id === id);
  const e = nuevo ? { titulo: '', fecha: isoDay(new Date()), hora: '', categoria: '', lugar: '', organiza: 'Municipalidad de Laborde' } : { ...ex, fecha: eventoDia(ex) };
  formModal({
    title: nuevo ? 'Agregar actividad' : 'Editar actividad', fields: EV_FIELDS(e), before: catList(),
    onSave: v => {
      const obj = { id: nuevo ? nextId(state.eventos.eventos) : ex.id, titulo: v.titulo, fecha: v.fecha, hora: v.hora, categoria: v.categoria, lugar: v.lugar, organiza: v.organiza, imagen: ex?.imagen ? null };
      if (nuevo) state.eventos.eventos.push(obj); else state.eventos.eventos[state.eventos.eventos.indexOf(ex)] = obj;
      touch('eventos'); route(false); toast(nuevo ? 'Actividad agregada' : 'Actividad actualizada');
    }
  });
}

/* ---- Noticias ---- */
const NT_FIELDS = n => [
  { name: 'titulo', label: 'Título', value: n.titulo, required: true, wide: true },
  { name: 'fecha', label: 'Fecha', value: n.fecha, type: 'date', required: true },
  { name: 'categoria', label: 'Sección', value: newsCategory(n.categoria), type: 'select', options: NEWS_CATEGORIES },
  { name: 'resumen', label: 'Resumen para la portada', value: n.resumen, type: 'textarea', wide: true, required: true, hint: 'Un párrafo breve que invite a abrir la noticia.' },
  { name: 'contenido', label: 'Desarrollo completo', value: n.contenido || '', type: 'textarea', rows: 12, wide: true, required: true, hint: 'Escribí el cuerpo de la noticia. Separá los párrafos con una línea en blanco.' },
  { name: 'destacada', label: 'Mostrar como noticia principal en la portada', value: n.destacada, type: 'checkbox', wide: true }
];
function vNoticias() {
  if (editingNewsId !== null) return vNoticiaEditor();
  const list = [...state.noticias.noticias].sort((a, b) => b.fecha.localeCompare(a.fecha));
  return `
  <div class="adm-head"><p class="adm-lead" style="margin:0">Cargá el resumen, el desarrollo y fotos o videos desde el dispositivo. Solo una noticia puede ser la principal de la portada; el archivo conserva todas.</p><button class="btn btn--primary" type="button" data-act="new-noticia">Publicar noticia</button></div>
  ${list.length ? `<ul class="items">${list.map(n => `
    <li class="item">
      <div class="item__main">
        <p class="item__title">${esc(n.titulo)}</p>
        <p class="item__sub">${withTodo(n.resumen)}</p>
        <p class="item__meta"><span class="badge">Municipales</span><time class="item__sub" datetime="${esc(n.fecha)}">${esc(fmt(new Date(n.fecha + 'T12:00'), { day: 'numeric', month: 'long', year: 'numeric' }))}</time>${n.destacada ? '<span class="badge badge--accent">Principal</span>' : ''}</p>
      </div>
      <div class="item__actions">
        <button class="btn btn--ghost btn--sm" type="button" data-act="edit-noticia" data-id="${n.id}">Editar<span class="sr-only"> ${esc(n.titulo)}</span></button>
        <button class="btn btn--ghost btn--sm" type="button" data-act="del-noticia" data-id="${n.id}">Eliminar<span class="sr-only"> ${esc(n.titulo)}</span></button>
      </div></li>`).join('')}</ul>`
  : '<div class="empty"><h3>Todavía no hay noticias</h3><p>Publicá la primera con el botón de arriba.</p></div>'}`;
}
function vNoticiaEditor() {
  const nuevo = editingNewsId === 0;
  const existing = nuevo ? null : state.noticias.noticias.find(n => Number(n.id) === Number(editingNewsId));
  if (!nuevo && !existing) { editingNewsId = null; return vNoticias(); }
  const n = { ...(existing || { titulo: '', fecha: isoDay(new Date()), categoria: 'municipales', resumen: '', contenido: '', destacada: false }), ...(newsEditorFields || {}) };
  return `
  <div class="news-editor__top"><button class="btn btn--ghost" type="button" data-act="cancel-noticia">← Volver al archivo</button><p class="adm-lead">${nuevo ? 'Nueva noticia' : 'Editando noticia'} · Los cambios quedan como borrador hasta que los publiques.</p></div>
  <form class="news-editor" data-form="noticia-editor" novalidate>
    <section class="card adm-block"><h2>Contenido</h2><div class="form-grid">${NT_FIELDS(n).map(f => fieldHTML(f, 'news')).join('')}</div></section>
    <section class="card adm-block news-editor__media" aria-labelledby="news-media-title">
      <h2 id="news-media-title">Fotos y videos</h2>
      <p>Elegí archivos del dispositivo. Se aceptan imágenes JPG, PNG, WebP y AVIF (hasta 10 MB) y videos MP4, WebM o MOV (hasta 50 MB). Los videos conservan su proporción original.</p>
      <label class="news-upload__picker" for="news-media-files"><span aria-hidden="true">＋</span><strong>Seleccionar fotos o videos</strong><small>Podés elegir varios archivos a la vez.</small></label>
      <input id="news-media-files" class="news-upload__input" type="file" accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm,video/quicktime" multiple>
      <p id="news-upload-status" class="news-upload__status" role="status" aria-live="polite"></p>
      <div id="news-media-list" class="news-media-list">${newsMediaListHTML()}</div>
      <p class="hint">Se requiere una imagen principal para publicar. Si la quitás, la primera foto adicional pasa a ser la principal.</p>
    </section>
    <div class="news-editor__actions"><button class="btn btn--ghost" type="button" data-act="cancel-noticia">Cancelar</button><button class="btn btn--primary" type="submit">Guardar borrador de noticia</button></div>
  </form>`;
}
function newsMediaListHTML() {
  const escName = name => esc(name.split('/').pop());
  const picture = name => `<img src="${u(`assets/img/noticias/${name.split('/').map(encodeURIComponent).join('/')}`)}" alt="Vista previa de ${escName(name)}" loading="lazy">`;
  const video = name => `<video controls preload="metadata" playsinline><source src="${u(`assets/media/noticias/${name.split('/').map(encodeURIComponent).join('/')}`)}"></video>`;
  const rows = [];
  if (newsMediaDraft.cover) rows.push({ kind: 'cover', name: newsMediaDraft.cover, label: 'Imagen principal', preview: picture(newsMediaDraft.cover) });
  newsMediaDraft.images.forEach((name, index) => rows.push({ kind: 'image', index, name, label: 'Imagen adicional', preview: picture(name) }));
  newsMediaDraft.videos.forEach((name, index) => rows.push({ kind: 'video', index, name, label: 'Video', preview: video(name) }));
  return rows.length ? rows.map(item => `<figure class="news-media-item">${item.preview}<figcaption><span><strong>${item.label}</strong><small>${escName(item.name)}</small></span><button class="btn btn--ghost btn--sm" type="button" data-news-remove="${item.kind}" ${item.index != null ? `data-index="${item.index}"` : ''} aria-label="Quitar ${item.label.toLowerCase()} ${escName(item.name)}">Quitar</button></figcaption></figure>`).join('') : '<p class="empty">Todavía no agregaste archivos a esta noticia.</p>';
}
function editNoticia(id) {
  const ex = id == null ? null : state.noticias.noticias.find(n => Number(n.id) === Number(id));
  editingNewsId = ex ? ex.id : 0;
  newsEditorFields = null;
  newsMediaDraft = { cover: ex?.imagen || '', images: [...(ex?.imagenes || [])], videos: [...(ex?.videos || [])] };
  route(false);
}
async function uploadNewsFiles(files, input) {
  const status = $('#news-upload-status');
  const selected = [...files];
  if (!selected.length) return;
  const skipped = [];
  input.disabled = true;
  try {
    for (let i = 0; i < selected.length; i++) {
      const file = selected[i], extension = file.name.split('.').pop().toLowerCase();
      const isVideo = file.type.startsWith('video/') || ['mp4', 'webm', 'mov'].includes(extension);
      const isImage = file.type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'avif'].includes(extension);
      const maxBytes = isVideo ? 50 * 1024 * 1024 : 10 * 1024 * 1024;
      if ((!isVideo && !isImage) || file.size > maxBytes) {
        skipped.push(`${file.name} (tipo no admitido o supera ${isVideo ? '50' : '10'} MB)`);
        continue;
      }
      if (isVideo && newsMediaDraft.videos.length >= 8) { skipped.push(`${file.name} (máximo de 8 videos por noticia)`); continue; }
      if (isImage && newsMediaDraft.images.length + (newsMediaDraft.cover ? 1 : 0) >= 13) { skipped.push(`${file.name} (máximo de 13 imágenes por noticia)`); continue; }
      status.textContent = `Subiendo ${i + 1} de ${selected.length}: ${file.name}`;
      const form = new FormData(); form.append('file', file);
      const result = await new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open('POST', u('api/admin/upload-news-media.php'));
        request.withCredentials = true;
        request.setRequestHeader('X-CSRF-Token', csrfToken);
        request.upload.addEventListener('progress', progress => {
          if (progress.lengthComputable) status.textContent = `Subiendo ${i + 1} de ${selected.length}: ${Math.round(progress.loaded / progress.total * 100)}%`;
        });
        request.addEventListener('load', () => {
          let payload = {};
          if (request.status < 200 || request.status >= 300) {
            try { payload = JSON.parse(request.responseText); } catch { /* el hosting puede devolver una página HTML */ }
            reject(new Error(payload.error || `No se pudo subir ${file.name} (HTTP ${request.status}).`));
            return;
          }
          try { payload = JSON.parse(request.responseText); }
          catch {
            const type = request.getResponseHeader('Content-Type') || 'sin Content-Type';
            reject(new Error(`El servidor respondió HTTP ${request.status} (${type}), pero no devolvió JSON. Revisá errores o advertencias PHP en el endpoint.`));
            return;
          }
          if (payload.ok !== true || !['image', 'video'].includes(payload.kind) || typeof payload.name !== 'string' || !payload.name) {
            reject(new Error('PHP recibió la carga, pero no confirmó el tipo y el nombre del archivo. Actualizá api/admin/upload-news-media.php por FTP.'));
            return;
          }
          resolve(payload);
        });
        request.addEventListener('error', () => reject(new Error(`Se interrumpió la carga de ${file.name}. Revisá la conexión e intentá de nuevo.`)));
        request.send(form);
      });
      if (result.kind === 'image') {
        if (!newsMediaDraft.cover) newsMediaDraft.cover = result.name;
        else newsMediaDraft.images.push(result.name);
      } else if (result.kind === 'video') newsMediaDraft.videos.push(result.name);
      $('#news-media-list').innerHTML = newsMediaListHTML();
    }
    status.textContent = skipped.length
      ? `Carga terminada. No se agregaron: ${skipped.join(', ')}.`
      : 'Carga terminada. Guardá el borrador y después publicá los cambios.';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    input.value = ''; input.disabled = false;
  }
}

/* ---- Banco de medicamentos ---- */
const MED_UNITS = [['comprimidos', 'comprimidos'], ['capsulas', 'cápsulas'], ['frascos', 'frascos'], ['ampollas', 'ampollas'], ['tubos', 'tubos'], ['sobres', 'sobres'], ['unidades', 'unidades']];
const MED_MOVEMENT_TYPES = [['ingreso', 'Ingreso'], ['entrega', 'Entrega'], ['ajuste', 'Ajuste de inventario'], ['baja', 'Baja / retiro']];
const medMovements = () => state.medicamentos.movimientos || [];
function vMedicamentos() {
  const products = state.medicamentos.productos || [];
  const available = products.filter(item => item.cantidad > 0);
  const movements = [...medMovements()].sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))).slice(0, 100);
  return `
    <div class="alert alert--warn adm-block"><p><strong>Uso responsable:</strong> publicá solo datos de disponibilidad. No incluyas nombres de pacientes, diagnósticos ni información de recetas. La receta médica debe verificarse en el Hospital al momento del retiro.</p></div>
    <section class="adm-block" aria-labelledby="med-stock-title">
      <div class="adm-head"><div><h2 id="med-stock-title">Disponibilidad</h2><p class="adm-lead">${available.length} ${available.length === 1 ? 'medicamento disponible' : 'medicamentos disponibles'}</p></div><button class="btn btn--primary" type="button" data-act="new-medicamento">Agregar medicamento</button></div>
      ${products.length ? `<ul class="items">${products.map(item => `<li class="item"><div class="item__main"><p class="item__title">${esc(item.nombre)}</p><p class="item__sub">${esc(item.presentacion)} · ${item.cantidad} ${esc(item.unidad)}</p>${item.nota_publica ? `<p>${esc(item.nota_publica)}</p>` : ''}<p class="item__meta"><span class="badge ${item.cantidad > 0 ? 'badge--online' : 'badge--soon'}">${item.cantidad > 0 ? 'Disponible' : 'Sin disponibilidad'}</span></p></div><div class="item__actions"><button class="btn btn--ghost btn--sm" type="button" data-act="edit-medicamento" data-id="${item.id}">Actualizar stock<span class="sr-only"> de ${esc(item.nombre)}</span></button></div></li>`).join('')}</ul>` : '<div class="empty"><h3>Banco vacío</h3><p>Agregá los medicamentos cuya disponibilidad confirmó el Hospital.</p></div>'}
    </section>
    <section class="adm-block" aria-labelledby="med-history-title"><div class="adm-head"><div><h2 id="med-history-title">Historial de movimientos</h2><p class="adm-lead">Solo visible para administración.</p></div></div>
      ${movements.length ? `<ol class="med-history">${movements.map(move => `<li class="med-history__item"><div><strong>${esc(move.nombre)}</strong><span>${esc((MED_MOVEMENT_TYPES.find(type => type[0] === move.tipo) || ['', 'Movimiento'])[1])} · ${Math.abs(move.delta)} ${esc(move.unidad)} · saldo ${move.saldo}</span>${move.detalle ? `<small>${esc(move.detalle)}</small>` : ''}</div><time datetime="${esc(move.fecha)}">${esc(fmt(new Date(move.fecha), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }))}</time></li>`).join('')}</ol>` : '<div class="empty"><h3>Sin movimientos</h3><p>El historial se genera automáticamente al publicar cambios de stock.</p></div>'}
    </section>`;
}
function editMedicamento(id) {
  const list = state.medicamentos.productos;
  const nuevo = id == null, ex = nuevo ? null : list.find(item => item.id === id);
  if (!nuevo && !ex) return;
  const item = ex || { nombre: '', presentacion: '', cantidad: 0, unidad: 'unidades', nota_publica: '', _tipoMovimiento: 'ingreso', _notaMovimiento: '' };
  const fields = [
    { name: 'nombre', label: 'Nombre del medicamento', value: item.nombre, required: true, wide: true },
    { name: 'presentacion', label: 'Presentación o concentración', value: item.presentacion, required: true, wide: true, hint: 'Ej.: comprimidos de 500 mg. No agregues indicaciones de uso.' },
    { name: 'cantidad', label: 'Cantidad disponible', value: item.cantidad, type: 'number', min: 0, max: 100000, required: true },
    { name: 'unidad', label: 'Unidad', value: item.unidad, type: 'select', options: MED_UNITS },
    { name: 'nota_publica', label: 'Nota pública opcional', value: item.nota_publica || '', type: 'textarea', rows: 2, wide: true, hint: 'No incluir datos de pacientes ni información clínica.' },
    { name: '_tipoMovimiento', label: 'Tipo de movimiento de stock', value: item._tipoMovimiento || 'ingreso', type: 'select', options: MED_MOVEMENT_TYPES },
    { name: '_notaMovimiento', label: 'Motivo del movimiento', value: item._notaMovimiento || '', wide: true, hint: 'Obligatorio cuando cambia la cantidad. Solo queda visible en el historial interno de administración.' }
  ];
  formModal({
    title: nuevo ? 'Agregar medicamento' : `Actualizar ${ex.nombre}`,
    before: '<div class="alert alert--warn"><p>Los cambios de cantidad generan un movimiento en el historial interno de administración. Para una baja, dejá el saldo en cero.</p></div>',
    fields,
    onSave: values => {
      const oldQuantity = ex?.cantidad || 0;
      const changed = values.cantidad !== oldQuantity;
      if (changed && !values._notaMovimiento.trim()) { toast('Indicá el motivo del cambio de stock.', 'danger'); return false; }
      const delta = values.cantidad - oldQuantity;
      if (changed && delta > 0 && !['ingreso', 'ajuste'].includes(values._tipoMovimiento)) { toast('Para aumentar el stock, elegí Ingreso o Ajuste.', 'danger'); return false; }
      if (changed && delta < 0 && !['entrega', 'ajuste', 'baja'].includes(values._tipoMovimiento)) { toast('Para reducir el stock, elegí Entrega, Ajuste o Baja.', 'danger'); return false; }
      if (changed && values._tipoMovimiento === 'baja' && values.cantidad !== 0) { toast('Para registrar una baja, la cantidad debe quedar en cero.', 'danger'); return false; }
      const result = {
        id: nuevo ? nextId(list) : ex.id,
        nombre: values.nombre,
        presentacion: values.presentacion,
        cantidad: values.cantidad,
        unidad: values.unidad,
        nota_publica: values.nota_publica,
        ...(changed ? { _tipoMovimiento: values._tipoMovimiento, _notaMovimiento: values._notaMovimiento } : {})
      };
      if (nuevo) list.push(result); else list[list.indexOf(ex)] = result;
      touch('medicamentos'); route(false); toast(nuevo ? 'Medicamento agregado al borrador' : 'Stock actualizado en el borrador');
    }
  });
}

/* ---- Datos del municipio ---- */
const CONTACT_FIELDS = c => [
  { name: 'direccion', label: 'Dirección del Palacio Municipal', value: c.direccion, wide: true },
  { name: 'telefono', label: 'Teléfono', value: c.telefono, inputmode: 'tel' },
  { name: 'email', label: 'Email institucional', value: c.email, type: 'email', autocomplete: 'off' },
  { name: 'horarios', label: 'Horarios de atención', value: c.horarios, type: 'textarea', rows: 2, wide: true }
];
const OFFICE_FIELDS = [
  ['nombre', 'Nombre del edificio', 'text', 120],
  ['direccion', 'Dirección', 'text', 240],
  ['telefono', 'Teléfono visible', 'text', 80],
  ['tel', 'Teléfono para llamar', 'tel', 40],
  ['email', 'Correo electrónico', 'email', 190],
  ['horarios', 'Horario de atención', 'text', 180]
];
const MUNICIPAL_DOCUMENT_TYPES = [
  ['ordinance', 'Ordenanza municipal'],
  ['budget', 'Proyecto de presupuesto'],
  ['balance', 'Balance']
];
const municipalDocumentType = type => MUNICIPAL_DOCUMENT_TYPES.find(([value]) => value === type)?.[1] || type;
function municipalDocumentRow(document) {
  const number = document.number ? `${esc(document.number)} · ` : '';
  return `<li class="adm-document-row">
    <div><strong>${number}${esc(document.title)}</strong><span>${esc(municipalDocumentType(document.type))} · ${esc(document.year)}</span></div>
    <div class="item__actions">
      <button class="btn btn--ghost btn--sm" type="button" data-act="edit-municipal-document" data-id="${esc(document.id)}">Editar</button>
      <button class="btn btn--ghost btn--sm" type="button" data-act="del-municipal-document" data-id="${esc(document.id)}" aria-label="Quitar ${esc(document.title)}">Quitar</button>
    </div>
  </li>`;
}
function municipalDocumentRows(documents) {
  if (!documents.length) return '<p class="empty">Todavía no hay documentos municipales cargados.</p>';
  const otherDocuments = documents.filter(document => document.type !== 'ordinance');
  const ordinancesByYear = documents.filter(document => document.type === 'ordinance').reduce((groups, document) => {
    const year = Number(document.year);
    if (!groups.has(year)) groups.set(year, []);
    groups.get(year).push(document);
    return groups;
  }, new Map());
  const ordinanceGroups = [...ordinancesByYear.entries()]
    .sort(([yearA], [yearB]) => yearA - yearB)
    .map(([year, ordinances]) => {
      ordinances.sort((a, b) => {
        const numberA = Number.parseInt(a.number, 10);
        const numberB = Number.parseInt(b.number, 10);
        return (Number.isNaN(numberA) ? Infinity : numberA) - (Number.isNaN(numberB) ? Infinity : numberB)
          || a.title.localeCompare(b.title, 'es');
      });
      return `<details class="adm-document-year">
        <summary>Año ${esc(year)}<span class="adm-document-year__count">${ordinances.length}</span></summary>
        <ul class="items adm-document-list">${ordinances.map(municipalDocumentRow).join('')}</ul>
      </details>`;
    });
  return [
    otherDocuments.length ? `<h3 class="adm-document-list-heading">Presupuestos y balances</h3><ul class="items adm-document-list">${otherDocuments.map(municipalDocumentRow).join('')}</ul>` : '',
    ordinanceGroups.length ? `<h3 class="adm-document-list-heading">Ordenanzas por año</h3><div class="adm-document-years">${ordinanceGroups.join('')}</div>` : ''
  ].join('');
}
function municipalDocumentFormHTML() {
  return `<fieldset class="adm-municipal-document-form" data-municipal-document-form>
    <legend id="municipal-document-form-title">Agregar documento</legend>
    <input id="municipal-document-id" type="hidden" value="">
    <div class="form-grid">
      <div class="field"><label for="municipal-document-type">Tipo</label><select class="input" id="municipal-document-type">${MUNICIPAL_DOCUMENT_TYPES.map(([value, label]) => `<option value="${value}">${esc(label)}</option>`).join('')}</select></div>
      <div class="field"><label for="municipal-document-year">Año</label><input class="input" id="municipal-document-year" type="number" min="2017" max="2100" value="2026" required></div>
      <div class="field"><label for="municipal-document-number">Número (opcional)</label><input class="input" id="municipal-document-number" maxlength="40" autocomplete="off"></div>
      <div class="field span-2"><label for="municipal-document-title">Título</label><input class="input" id="municipal-document-title" maxlength="180" required autocomplete="off"></div>
      <div class="field span-2"><label for="municipal-document-description">Descripción breve (opcional)</label><input class="input" id="municipal-document-description" maxlength="300" autocomplete="off" placeholder="Ej.: Compra de barredora"></div>
      <div class="field span-2"><label for="municipal-document-file">Archivo PDF ${'<span class="municipal-document-file-optional">(obligatorio al agregar; opcional al editar)</span>'}</label><input class="input" id="municipal-document-file" type="file" accept="application/pdf,.pdf"><span class="hint">PDF de hasta 25 MB. El archivo se guarda en la carpeta del año seleccionado.</span></div>
    </div>
    <p class="adm-municipal-document-status" id="municipal-document-status" role="status" aria-live="polite"></p>
    <div class="form-actions"><button class="btn btn--primary" type="button" data-act="save-municipal-document">Agregar documento</button><button class="btn btn--ghost" type="button" data-act="cancel-municipal-document" hidden>Cancelar edición</button></div>
  </fieldset>`;
}
const officeHTML = (office = {}, index = 0) => `
  <fieldset class="card adm-block" data-contact-office>
    <legend>Edificio municipal ${index + 1}</legend>
    <div class="form-grid">${OFFICE_FIELDS.map(([key, label, type, maxLength]) => `
      <div class="field"><label>${label}<input class="input" type="${type}" maxlength="${maxLength}" data-office-field="${key}" value="${esc(office[key] || '')}" autocomplete="off"></label></div>
    `).join('')}</div>
    <button class="btn btn--ghost btn--sm" type="button" data-act="del-sede">Quitar edificio</button>
  </fieldset>`;
function renumberOffices(root) {
  $$('[data-contact-office]', root).forEach((office, index) => {
    $('legend', office).textContent = `Edificio municipal ${index + 1}`;
  });
}
const rowHTML = (kind, a = '', b = '') => {
  const t = kind === 'red' ? ['Red social', 'Dirección web', 'url', 'https://…'] : ['Servicio', 'Número', 'tel', ''];
  return `<div class="row" data-row="${kind}">
    <div class="field"><label>${t[0]}<input class="input" data-k="a" value="${esc(a)}" autocomplete="off"></label></div>
    <div class="field"><label>${t[1]}<input class="input" data-k="b" value="${esc(b)}" ${kind === 'red' ? 'type="url"' : 'inputmode="tel"'} placeholder="${t[3]}" autocomplete="off"></label></div>
    <button class="btn btn--ghost btn--sm" type="button" data-act="del-row">Quitar<span class="sr-only"> ${t[0].toLowerCase()}</span></button>
  </div>`;
};
function vSitio() {
  const s = state.site;
  return `
  <form data-form="sitio" novalidate>
    <section class="card adm-block" aria-labelledby="s-con">
      <h2 id="s-con">Edificios municipales del pie de página</h2>
      <p class="adm-lead">Estos datos son los que se muestran en el contacto público del sitio.</p>
      <div id="contact-offices">${(Array.isArray(s.contacto.sedes) ? s.contacto.sedes : []).map(officeHTML).join('')}</div>
      <button class="btn btn--ghost btn--sm" type="button" data-act="add-sede">Agregar edificio</button>
    </section>
    <details class="card adm-block">
      <summary>Contacto general de respaldo</summary>
      <p class="hint">Se muestra únicamente si no hay edificios municipales cargados.</p>
      <div class="form-grid">${CONTACT_FIELDS(s.contacto).map(f => fieldHTML(f, 'con')).join('')}</div>
    </details>
    <section class="card adm-block" aria-labelledby="s-red">
      <h2 id="s-red">Redes sociales</h2>
      <div class="rows" id="rows-red">${s.redes.map(r => rowHTML('red', r.nombre, r.url)).join('')}</div>
      <button class="btn btn--ghost btn--sm" type="button" data-act="add-row" data-kind="red" style="align-self:start">Agregar red</button>
    </section>
    <section class="card adm-block" aria-labelledby="s-em">
      <h2 id="s-em">Teléfonos de emergencia</h2>
      <div class="rows" id="rows-emer">${s.emergencias.map(r => rowHTML('emer', r.nombre, r.tel)).join('')}</div>
      <button class="btn btn--ghost btn--sm" type="button" data-act="add-row" data-kind="emer" style="align-self:start">Agregar teléfono</button>
    </section>
    <section class="card adm-block" aria-labelledby="s-docs">
      <h2 id="s-docs">Documentos municipales</h2>
      <p class="adm-lead">Cargá presupuestos, balances y ordenanzas. Los cambios se publican junto con los datos del municipio.</p>
      ${municipalDocumentFormHTML()}
      <div id="municipal-documents-list">${municipalDocumentRows(Array.isArray(s.documentos) ? s.documentos : [])}</div>
    </section>
    <div class="form-actions"><button class="btn btn--primary" type="submit">Guardar datos del municipio</button></div>
  </form>`;
}

function resetMunicipalDocumentForm() {
  $('#municipal-document-id').value = '';
  $('#municipal-document-type').value = 'ordinance';
  $('#municipal-document-year').value = '2026';
  $('#municipal-document-number').value = '';
  $('#municipal-document-title').value = '';
  $('#municipal-document-description').value = '';
  $('#municipal-document-file').value = '';
  $('#municipal-document-form-title').textContent = 'Agregar documento';
  $('#municipal-document-status').textContent = '';
  $('[data-act="save-municipal-document"]').textContent = 'Agregar documento';
  $('[data-act="cancel-municipal-document"]').hidden = true;
}

function editMunicipalDocument(id) {
  const document = state.site.documentos.find(item => item.id === id);
  if (!document) return toast('No se encontró el documento municipal.', 'danger');
  $('#municipal-document-id').value = document.id;
  $('#municipal-document-type').value = document.type;
  $('#municipal-document-year').value = String(document.year);
  $('#municipal-document-number').value = document.number || '';
  $('#municipal-document-title').value = document.title;
  $('#municipal-document-description').value = document.description || '';
  $('#municipal-document-file').value = '';
  $('#municipal-document-form-title').textContent = 'Editar documento';
  $('#municipal-document-status').textContent = `PDF actual: ${document.file.split('/').pop()}. Seleccioná otro archivo solo si querés reemplazarlo.`;
  $('[data-act="save-municipal-document"]').textContent = 'Guardar documento';
  $('[data-act="cancel-municipal-document"]').hidden = false;
  $('#municipal-document-title').focus();
}

async function uploadMunicipalPDF(file, year) {
  const body = new FormData();
  body.append('year', String(year));
  body.append('file', file);
  const response = await fetch(u('api/admin/upload-municipal-document.php'), {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken },
    body,
    credentials: 'same-origin',
    cache: 'no-store'
  });
  let result;
  try { result = await response.json(); } catch { result = {}; }
  if (!response.ok) throw new Error(result.error || `No se pudo subir el PDF (${response.status}).`);
  if (result.ok !== true || typeof result.file !== 'string' || !result.file.startsWith(`assets/img/PDFs/${year}/`)) {
    throw new Error('El servidor no confirmó la ubicación del PDF.');
  }
  return result.file;
}

async function saveMunicipalDocument(button) {
  const status = $('#municipal-document-status');
  const id = $('#municipal-document-id').value;
  const type = $('#municipal-document-type').value;
  const year = Number($('#municipal-document-year').value);
  const number = $('#municipal-document-number').value.trim();
  const title = $('#municipal-document-title').value.trim();
  const description = $('#municipal-document-description').value.trim();
  const file = $('#municipal-document-file').files[0] || null;
  const current = id ? state.site.documentos.find(item => item.id === id) : null;
  if (!MUNICIPAL_DOCUMENT_TYPES.some(([value]) => value === type) || !Number.isInteger(year) || year < 2017 || year > 2100 || !title || title.length > 180 || number.length > 40 || description.length > 300) {
    return toast('Revisá tipo, año, título, número y descripción del documento.', 'danger', 5000);
  }
  if (!current && !file) return toast('Seleccioná el PDF que querés agregar.', 'danger', 5000);
  if (file && (file.size < 1 || file.size > 25 * 1024 * 1024 || (!file.type.includes('pdf') && !file.name.toLowerCase().endsWith('.pdf')))) {
    return toast('Seleccioná un archivo PDF válido de hasta 25 MB.', 'danger', 5000);
  }

  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  status.setAttribute('aria-busy', 'true');
  status.textContent = file ? 'Subiendo PDF…' : 'Guardando cambios…';
  try {
    const filePath = file ? await uploadMunicipalPDF(file, year) : current.file;
    const document = {
      id: current?.id || `document-${year}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type,
      year,
      number,
      title,
      description,
      file: filePath
    };
    if (current) state.site.documentos[state.site.documentos.indexOf(current)] = document;
    else state.site.documentos.push(document);
    touch('site');
    route(false);
    toast(current ? 'Documento actualizado en el borrador' : 'Documento agregado al borrador');
  } catch (error) {
    console.error(error);
    status.textContent = error.message || 'No se pudo guardar el documento.';
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    status.removeAttribute('aria-busy');
  }
}

/* ==========================================================
   Eventos de la página
   ========================================================== */
document.addEventListener('submit', e => {
  const form = e.target.closest('[data-form]'); if (!form) return;
  e.preventDefault();
  if (form.dataset.form === 'sitio' && document.activeElement.closest('[data-municipal-document-form]')) return;
  if (form.dataset.form === 'noticia-editor') {
    const fields = NT_FIELDS({ ...newsEditorFields, ...(editingNewsId && editingNewsId !== 0 ? state.noticias.noticias.find(n => Number(n.id) === Number(editingNewsId)) : {}) });
    const v = readFields(form, fields, 'news'); if (!v) return;
    if (!newsMediaDraft.cover && newsMediaDraft.images.length) newsMediaDraft.cover = newsMediaDraft.images.shift();
    if (!newsMediaDraft.cover) return toast('Agregá una imagen principal antes de guardar la noticia.', 'danger', 5000);
    const ex = editingNewsId === 0 ? null : state.noticias.noticias.find(n => Number(n.id) === Number(editingNewsId));
    const obj = { id: ex?.id || nextId(state.noticias.noticias), titulo: v.titulo, fecha: v.fecha, categoria: v.categoria, resumen: v.resumen, contenido: v.contenido, imagen: newsMediaDraft.cover, imagenes: [...newsMediaDraft.images], videos: [...newsMediaDraft.videos] };
    if (v.destacada) { state.noticias.noticias.forEach(item => delete item.destacada); obj.destacada = true; }
    if (ex) state.noticias.noticias[state.noticias.noticias.indexOf(ex)] = obj; else state.noticias.noticias.push(obj);
    state.noticias.noticias.forEach(item => { item.categoria = newsCategory(item.categoria); });
    editingNewsId = null; newsEditorFields = null; newsMediaDraft = { cover: '', images: [], videos: [] };
    touch('noticias'); route(false); toast(ex ? 'Noticia actualizada en el borrador' : 'Noticia agregada al borrador');
  } else if (form.dataset.form === 'sitio') {
    const fields = CONTACT_FIELDS(state.site.contacto), v = readFields(form, fields, 'con'); if (!v) return;
    const offices = $$('[data-contact-office]', form).map(row => Object.fromEntries(
      OFFICE_FIELDS.map(([key]) => [key, $(`[data-office-field="${key}"]`, row).value.trim()])
    )).filter(office => Object.values(office).some(Boolean));
    const invalidOffice = offices.some(office =>
      !office.nombre ||
      (office.tel && !/^[+0-9().\s-]+$/.test(office.tel)) ||
      (office.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(office.email))
    );
    if (invalidOffice) return toast('Revisá los edificios: cada uno necesita nombre y los teléfonos y correos deben ser válidos.', 'danger', 5000);
    const rows = k => $$(`[data-row="${k}"]`, form).map(r => ({ a: $('[data-k=a]', r).value.trim(), b: $('[data-k=b]', r).value.trim() })).filter(x => x.a || x.b);
    const redes = rows('red'), emer = rows('emer');
    const bad = [...redes.map(x => x.b), ...emer.map(x => x.b)].some((x, i) => !x) || redes.some(x => !/^https?:\/\//i.test(x.b));
    if (bad || [...redes, ...emer].some(x => !x.a)) return toast('Revisá las redes y teléfonos: cada fila necesita nombre y dato (las webs empiezan con https://)', 'danger', 5000);
    Object.assign(state.site.contacto, v);
    state.site.contacto.sedes = offices;
    state.site.redes = redes.map(x => ({ nombre: x.a, url: x.b }));
    state.site.emergencias = emer.map(x => ({ nombre: x.a, tel: x.b }));
    touch('site'); toast('Datos del municipio guardados'); route(false);
  }
});

document.addEventListener('input', e => {
  const form = e.target.closest('[data-form="noticia-editor"]');
  if (!form) return;
  newsEditorFields = Object.fromEntries(NT_FIELDS({}).map(field => {
    const control = $(`#news-${field.name}`, form);
    return [field.name, field.type === 'checkbox' ? control.checked : control.value];
  }));
});

document.addEventListener('change', e => {
  if (e.target.id === 'news-media-files') uploadNewsFiles(e.target.files, e.target);
});

document.addEventListener('click', e => {
  const removeMedia = e.target.closest('[data-news-remove]');
  if (removeMedia) {
    const { newsRemove: kind, index } = removeMedia.dataset;
    if (kind === 'cover') newsMediaDraft.cover = newsMediaDraft.images.shift() || '';
    else if (kind === 'image') newsMediaDraft.images.splice(Number(index), 1);
    else if (kind === 'video') newsMediaDraft.videos.splice(Number(index), 1);
    $('#news-media-list').innerHTML = newsMediaListHTML();
    return;
  }
  const chip = e.target.closest('[data-filter]');
  if (chip) { agendaFiltro = chip.dataset.filter; return route(false); }
  const b = e.target.closest('[data-act]'); if (!b) return;
  const id = Number(b.dataset.id), i = Number(b.dataset.i);
  switch (b.dataset.act) {
    case 'save-municipal-document': return saveMunicipalDocument(b);
    case 'cancel-municipal-document': return resetMunicipalDocumentForm();
    case 'edit-municipal-document': return editMunicipalDocument(b.dataset.id);
    case 'del-municipal-document': {
      const document = state.site.documentos.find(item => item.id === b.dataset.id);
      if (!document) return toast('No se encontró el documento municipal.', 'danger');
      return confirmModal({
        title: 'Quitar documento municipal',
        text: `¿Quitar “${esc(document.title)}” del sitio? El archivo PDF no se elimina del servidor.`,
        onOk: () => {
          state.site.documentos = state.site.documentos.filter(item => item.id !== document.id);
          touch('site');
          route(false);
          toast('Documento quitado del borrador', 'info');
        }
      });
    }
    case 'account-new': return editAccount();
    case 'account-edit': return editAccount(adminUsers.find(user => user.id === id));
    case 'cancel-noticia': editingNewsId = null; newsEditorFields = null; newsMediaDraft = { cover: '', images: [], videos: [] }; return route(false);
    case 'new-farmacia': return editFarmacia();
    case 'edit-farmacia': return editFarmacia(id);
    case 'new-turno': return editTurno();
    case 'edit-turno': return editTurno(b.dataset.date, true);
    case 'move-turn': return moveTurn(b.dataset.date, Number(b.dataset.delta));
    case 'new-aviso': return editAviso();
    case 'edit-aviso': return editAviso(i);
    case 'del-aviso': return confirmModal({ title: 'Eliminar aviso', text: `¿Eliminar “${esc(state.hoy.avisos[i].titulo)}”? Va a dejar de verse en la portada.`, onOk: () => { state.hoy.avisos.splice(i, 1); touch('hoy'); route(false); toast('Aviso eliminado', 'info'); } });
    case 'new-evento': return editEvento();
    case 'edit-evento': return editEvento(id);
    case 'del-evento': { const ev = state.eventos.eventos.find(x => x.id === id); return confirmModal({ title: 'Eliminar actividad', text: `¿Eliminar “${esc(ev.titulo)}” de la agenda?`, onOk: () => { state.eventos.eventos = state.eventos.eventos.filter(x => x.id !== id); touch('eventos'); route(false); toast('Actividad eliminada', 'info'); } }); }
    case 'new-noticia': return editNoticia();
    case 'edit-noticia': return editNoticia(id);
    case 'del-noticia': { const n = state.noticias.noticias.find(x => x.id === id); return confirmModal({ title: 'Eliminar novedad', text: `¿Eliminar “${esc(n.titulo)}”?`, onOk: () => { state.noticias.noticias = state.noticias.noticias.filter(x => x.id !== id); touch('noticias'); route(false); toast('Novedad eliminada', 'info'); } }); }
    case 'new-medicamento': return editMedicamento();
    case 'edit-medicamento': return editMedicamento(id);
    case 'add-sede': {
      const offices = $('#contact-offices');
      offices.insertAdjacentHTML('beforeend', officeHTML({}, $$('[data-contact-office]', offices).length));
      renumberOffices(offices);
      return;
    }
    case 'del-sede': {
      const offices = $('#contact-offices');
      b.closest('[data-contact-office]').remove();
      renumberOffices(offices);
      return;
    }
    case 'add-row': { const box = $(`#rows-${b.dataset.kind}`); box.insertAdjacentHTML('beforeend', rowHTML(b.dataset.kind)); $$('.input', box).at(-2)?.focus(); return; }
    case 'del-row': return b.closest('.row').remove();
  }
});

/* ---- Publicar con permisos validados por el servidor ---- */
async function publishDirty() {
  const published = [], failed = [];
  let immediateNoticePushes = 0, deferredNoticePushes = 0, failedNoticePushes = 0, noSubscriberNoticePushes = 0;
  for (const k of [...dirty]) {
    try {
      const result = await adminRequest(`api/admin/content.php?area=${encodeURIComponent(k)}`, {
        method: 'POST',
        body: JSON.stringify({ version: serverVersions[k], document: state[k] })
      });
      if (['hoy', 'medicamentos'].includes(k) && result.document) state[k] = result.document;
      serverVersions[k] = result.version;
      immediateNoticePushes += Number(result.sentNotifications || 0);
      deferredNoticePushes += Number(result.deferredNotifications || 0);
      failedNoticePushes += Number(result.failedNotifications || 0);
      noSubscriberNoticePushes += Number(result.noSubscriberNotifications || 0);
      published.push(k);
    } catch (error) {
      failed.push(`${FILES[k].label}: ${error.message}`);
    }
  }
  markPublished(published);
  if (published.length) toast(`${published.length === 1 ? 'Se publicó' : 'Se publicaron'} ${published.map(k => FILES[k].label).join(', ')}`, 'ok', 5000);
  if (immediateNoticePushes) toast(`${immediateNoticePushes} ${immediateNoticePushes === 1 ? 'aviso urgente enviado' : 'avisos urgentes enviados'}.`, 'ok', 5000);
  if (deferredNoticePushes) toast('Aviso publicado; el cron intentará enviar el push en el próximo ciclo.', 'info', 6000);
  if (failedNoticePushes) toast('Aviso publicado, pero hubo entregas fallidas. Revisá el estado del envío antes de reintentar.', 'danger', 6500);
  if (noSubscriberNoticePushes) toast('Aviso publicado; no hay suscripciones activas para recibir el push.', 'info', 6000);
  if (failed.length) toast(failed[0], 'danger', 6000);
  return failed.length === 0;
}

$('#btn-publish').addEventListener('click', () => {
  if (!dirty.size) return;
  openModal({
    title: 'Publicar cambios',
    html: `<p>Se publicarán los cambios de estas áreas:</p><ul>${[...dirty].map(k => `<li>${esc(FILES[k].label)}</li>`).join('')}</ul><p>El servidor va a comprobar que tu cuenta tenga permiso para cada área.</p>`,
    actions: [
      { label: 'Cerrar', variant: 'ghost' },
      { label: 'Publicar cambios', variant: 'primary', keepOpen: true, onClick: async dialog => {
        const button = $('[data-action="1"]', dialog);
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        try { if (await publishDirty()) dialog.close(); }
        finally { button.removeAttribute('aria-busy'); button.disabled = false; }
      } }
    ]
  });
});

/* ---------- Navegación ---------- */
function buildNav() {
  const visible = Object.entries(VIEWS).filter(([key]) => {
    if (key === 'resumen' || authUser?.is_superadmin) return true;
    const area = VIEW_AREA[key];
    return area ? canAccessArea(area) : false;
  });
  const link = ([k, v]) => `<a href="#${k}" data-nav="${k}">${ico(k)}<span>${esc(v.label)}</span></a>`;
  const html = visible.map(link).join('');
  $('#nav-side').innerHTML = html; $('#nav-tabs').innerHTML = html;
}
function route(moved = true) {
  const k = location.hash.slice(1);
  const requested = VIEWS[k] ? k : 'resumen';
  const requestedArea = VIEW_AREA[requested];
  current = requested === 'resumen' || authUser?.is_superadmin || (requestedArea && canAccessArea(requestedArea))
    ? requested
    : (Object.keys(VIEWS).find(key => key !== 'resumen' && VIEW_AREA[key] && canAccessArea(VIEW_AREA[key])) || 'resumen');
  const v = VIEWS[current];
  const title = current === 'noticias' && editingNewsId !== null ? (editingNewsId === 0 ? 'Nueva noticia' : 'Editar noticia') : v.title;
  $('#adm-title').textContent = title;
  document.title = `${title} — Panel municipal de Laborde`;
  $$('[data-nav]').forEach(a => a.dataset.nav === current ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const y = scrollY;
  $('#view').innerHTML = v.render();
  $('#view').removeAttribute('aria-busy');
  if (moved) { scrollTo(0, 0); $('#contenido').focus({ preventScroll: true }); } else scrollTo(0, y);
}
addEventListener('hashchange', () => route(true));

/* ---------- Arranque ---------- */
function showLogin(message = '') {
  authUser = null;
  csrfToken = '';
  $('#admin-app').hidden = true;
  $('#admin-login').hidden = false;
  $('#admin-login-error').textContent = message;
  $('#admin-email').focus();
}

function showLoadingError(error) {
  console.error(error);
  $('#view').innerHTML = `<div class="alert alert--danger" role="alert"><div><strong>No se pudo cargar el panel.</strong><br>${esc(error.message || 'Revisá la conexión y volvé a ingresar.')}</div></div>`;
  $('#view').removeAttribute('aria-busy');
}

async function enterPanel(user, token) {
  authUser = user;
  csrfToken = token;
  Object.keys(state).forEach(key => delete state[key]);
  Object.keys(original).forEach(key => delete original[key]);
  Object.keys(serverVersions).forEach(key => delete serverVersions[key]);
  dirty.clear();
  $('#admin-login').hidden = true;
  $('#admin-app').hidden = false;
  $('#admin-user-name').textContent = user.display_name;
  $('#admin-user-name').title = user.is_superadmin ? `${user.display_name} · Administrador general` : user.display_name;
  buildNav();
  updateStatus();
  try {
    await load();
    if (user.is_superadmin) await refreshAdminUsers();
    else adminUsers = [];
    route(false);
  }
  catch (error) { showLoadingError(error); }
}

$('#admin-login-form').addEventListener('submit', async event => {
  event.preventDefault();
  const submit = $('#admin-login-submit');
  const errorBox = $('#admin-login-error');
  submit.disabled = true;
  submit.setAttribute('aria-busy', 'true');
  errorBox.textContent = '';
  try {
    const response = await fetch(u('api/admin/login.php'), {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: $('#admin-email').value.trim(), password: $('#admin-password').value })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'No se pudo iniciar sesión.');
    $('#admin-password').value = '';
    await enterPanel(result.user, result.csrfToken);
  } catch (error) {
    errorBox.textContent = error.message || 'No se pudo conectar con el servidor.';
  } finally {
    submit.disabled = false;
    submit.removeAttribute('aria-busy');
  }
});

$('#admin-logout').addEventListener('click', async () => {
  try { await adminRequest('api/admin/logout.php', { method: 'POST', body: '{}' }); }
  catch (error) {
    console.error('No se pudo cerrar la sesión en el servidor.', error);
    toast('No se pudo cerrar la sesión. Intentá nuevamente.', 'danger');
    return;
  }
  showLogin('');
});

(async function boot() {
  $('#admin-login').hidden = true;
  try {
    const response = await fetch(u('api/admin/session.php'), { credentials: 'same-origin', cache: 'no-store' });
    const result = await response.json();
    if (result.authenticated) await enterPanel(result.user, result.csrfToken);
    else showLogin();
  } catch (error) {
    showLogin('No se pudo contactar el servicio de acceso. Revisá que PHP y la base estén configurados.');
  }
})();
