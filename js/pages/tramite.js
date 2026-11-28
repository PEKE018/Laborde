import { $, esc, fetchJSON } from '../core/utils.js';
import { openModal, toast, withBusy } from '../core/ui.js';
import { phoneBook, contactDetails, normalize, NEW_TAB_NOTE } from '../core/directory.js';

const ROOT = new URL('../../', import.meta.url);
const root = $('#tramite-root');
const CV_ENDPOINT = new URL('api/enviar-cv.php', ROOT);
const CV_MAX_BYTES = 5 * 1024 * 1024;
const CV_EXTENSIONS = ['pdf', 'doc', 'docx'];

/* ---------- Contenido ---------- */

function renderBlock(block) {
  switch (block.t) {
    case 'p':
      return `<p>${esc(block.texto)}</p>`;
    case 'subtitulo':
      return `<h3>${esc(block.texto)}</h3>`;
    case 'lista': {
      const tag = block.ordenada ? 'ol' : 'ul';
      return `<${tag}>${(block.items || []).map(item => `<li>${esc(item)}</li>`).join('')}</${tag}>`;
    }
    case 'aviso':
      return `<div class="directory-notice" role="note">${block.titulo ? `<strong>${esc(block.titulo)}</strong>` : ''}<span>${esc(block.texto)}</span></div>`;
    case 'boton':
      return `<p class="tramite-action"><a class="btn btn--primary btn--lg" href="${esc(block.href)}" target="_blank" rel="noopener noreferrer">${esc(block.texto)}<span aria-hidden="true"> ↗</span>${NEW_TAB_NOTE}</a></p>`;
    case 'cv':
      return '<p class="tramite-action"><button class="btn btn--primary btn--lg" type="button" data-open-cv>Enviar CV</button></p>';
    default:
      return '';
  }
}

const renderBlocks = (blocks = []) => blocks.map(renderBlock).join('');

function renderSections(sections = [], open = false) {
  if (!sections.length) return '';
  return `<div class="tramite-sections">${sections.map(section => `<details class="tramite-section"${open ? ' open' : ''}>
    <summary><h2>${esc(section.titulo)}</h2></summary>
    <div class="tramite-section__body">${renderBlocks(section.bloques)}</div>
  </details>`).join('')}</div>`;
}

function renderContact(tramite, areasById, book) {
  const areas = (tramite.areaIds || []).map(id => areasById.get(id)).filter(Boolean);
  const contacts = tramite.contactoSedes
    ? book.seats
    : areas.map(area => area.contacto && book.byName.get(normalize(area.contacto))).filter(Boolean);
  if (!contacts.length) return '';
  const lead = tramite.contactoSedes ? 'Para consultas, comunicate con la Municipalidad:' : '';
  return `<section class="tramite-contact" aria-labelledby="tramite-contact-title">
    <h2 id="tramite-contact-title">Dónde consultar</h2>
    ${areas.length ? `<p class="tramite-contact__areas">${esc(areas.map(area => area.nombre).join(' · '))}</p>` : ''}
    ${contactDetails(contacts, lead)}
  </section>`;
}

function renderPage(tramite, areasById, book) {
  const detail = tramite.detalle || {};
  document.title = `${tramite.nombre} — Municipalidad de Laborde`;
  root.innerHTML = `
    <nav class="breadcrumb" aria-label="Ruta de navegación"><a href="tramites.html">Trámites</a><span aria-hidden="true"> › </span><span>${esc(tramite.nombre)}</span></nav>
    <header class="tramite-head">
      <p class="directory-head__eyebrow">Trámite municipal</p>
      <h1>${esc(tramite.nombre)}</h1>
    </header>
    <div class="tramite-body">
      ${renderBlocks(detail.bloques)}
      ${renderSections(detail.secciones, Boolean(detail.abrirSecciones))}
    </div>
    ${renderContact(tramite, areasById, book)}
    <p class="tramite-back"><a class="btn btn--ghost" href="tramites.html">← Volver a trámites</a></p>`;
  root.removeAttribute('aria-busy');
  root.onclick = event => {
    if (event.target.closest('[data-open-cv]')) openCvForm();
  };
}

function renderNotFound() {
  document.title = 'Trámite no encontrado — Municipalidad de Laborde';
  root.innerHTML = `<header class="tramite-head"><h1>No encontramos ese trámite</h1></header>
    <p>Puede que el enlace esté desactualizado. Mirá el listado completo de trámites.</p>
    <p class="tramite-back"><a class="btn btn--primary" href="tramites.html">Ver trámites</a></p>`;
  root.removeAttribute('aria-busy');
}

/* ---------- Formulario "Enviar CV" ---------- */

const CV_FORM = `
<form class="cv-form" novalidate>
  <p class="hint">Completá tus datos y contanos tu experiencia, o adjuntá tu CV en PDF o Word. Podés hacer las dos cosas.</p>
  <div class="field">
    <label for="cv-nombre">Nombre y apellido</label>
    <input class="input" id="cv-nombre" name="nombre" type="text" autocomplete="name" maxlength="120" required>
  </div>
  <div class="field">
    <label for="cv-telefono">Teléfono de contacto</label>
    <input class="input" id="cv-telefono" name="telefono" type="tel" autocomplete="tel" inputmode="tel" maxlength="40" required>
  </div>
  <div class="field">
    <label for="cv-email">Correo electrónico</label>
    <input class="input" id="cv-email" name="email" type="email" autocomplete="email" maxlength="160" required>
  </div>
  <div class="field">
    <label for="cv-experiencia">Experiencia, currículum o profesión</label>
    <textarea class="input" id="cv-experiencia" name="experiencia" rows="6" maxlength="5000"></textarea>
  </div>
  <div class="field">
    <label for="cv-archivo">Adjuntar CV (opcional)</label>
    <input class="input" id="cv-archivo" name="archivo" type="file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document">
    <span class="hint">PDF, DOC o DOCX. Máximo 5 MB.</span>
  </div>
  <div class="cv-form__hp" aria-hidden="true"><label>No completar este campo<input name="sitio_web" type="text" tabindex="-1" autocomplete="off"></label></div>
  <p class="cv-form__hint">Tus datos se usan únicamente para gestionar tu postulación en la Oficina de Empleo.</p>
  <p class="cv-form__status" role="alert" hidden></p>
  <button class="btn btn--primary btn--block" type="submit">Enviar CV</button>
</form>`;

function openCvForm() {
  const dialog = openModal({ title: 'Enviar CV', html: CV_FORM, actions: [{ label: 'Cancelar', variant: 'ghost' }] });
  const form = $('form', dialog);
  const status = $('.cv-form__status', dialog);
  const submit = $('[type="submit"]', form);

  const clearErrors = () => {
    status.hidden = true;
    status.textContent = '';
    form.querySelectorAll('[aria-invalid]').forEach(field => field.removeAttribute('aria-invalid'));
  };
  const fail = (message, field) => {
    status.textContent = message;
    status.hidden = false;
    if (field) { field.setAttribute('aria-invalid', 'true'); field.focus(); }
    return false;
  };

  function validate() {
    clearErrors();
    const nombre = form.elements.nombre;
    const telefono = form.elements.telefono;
    const email = form.elements.email;
    const experiencia = form.elements.experiencia;
    const archivo = form.elements.archivo;
    const file = archivo.files[0];

    if (nombre.value.trim().length < 3) return fail('Ingresá tu nombre y apellido.', nombre);
    if (!/^[0-9+()\-\s.]{6,40}$/.test(telefono.value.trim())) return fail('Ingresá un teléfono de contacto válido.', telefono);
    if (!email.value.trim() || !email.checkValidity()) return fail('Ingresá un correo electrónico válido.', email);
    if (!experiencia.value.trim() && !file) return fail('Contanos tu experiencia o adjuntá tu CV.', experiencia);
    if (file) {
      const extension = file.name.split('.').pop().toLowerCase();
      if (!CV_EXTENSIONS.includes(extension)) return fail('El archivo debe ser PDF, DOC o DOCX.', archivo);
      if (file.size > CV_MAX_BYTES) return fail('El archivo supera los 5 MB. Probá con uno más liviano.', archivo);
    }
    return true;
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!validate()) return;
    await withBusy(submit, async () => {
      try {
        const response = await fetch(CV_ENDPOINT, { method: 'POST', body: new FormData(form) });
        let data = {};
        try { data = await response.json(); } catch { /* respuesta sin JSON */ }
        if (!response.ok || !data.ok) throw new Error(data.error || 'No pudimos enviar tu CV. Probá de nuevo en unos minutos.');
        form.outerHTML = '<div class="alert alert--ok" role="status"><p><strong>¡Gracias!</strong> Recibimos tu CV. Si surge una búsqueda laboral que coincida con tu perfil, la Oficina de Empleo se va a comunicar con vos.</p></div>';
        toast('CV enviado correctamente');
      } catch (error) {
        fail(error instanceof TypeError ? 'No pudimos conectarnos. Revisá tu conexión y probá de nuevo.' : error.message);
      }
    });
  });
}

/* ---------- Arranque ---------- */

try {
  const id = new URLSearchParams(location.search).get('id') || '';
  const [tramiteData, areaData, phoneData] = await Promise.all([
    fetchJSON(new URL('data/tramites.json', ROOT)),
    fetchJSON(new URL('data/areas.json', ROOT)),
    fetchJSON(new URL('data/telefonos.json', ROOT))
  ]);
  const tramite = (tramiteData.tramites || []).find(item => item.id === id && item.detalle);
  if (!tramite) renderNotFound();
  else renderPage(tramite, new Map((areaData.areas || []).map(area => [area.id, area])), phoneBook(phoneData));
} catch (error) {
  console.error('No se pudo cargar el trámite.', error);
  root.innerHTML = '<div class="alert alert--danger" role="alert">No pudimos cargar el trámite. Probá recargar la página.</div>';
  root.removeAttribute('aria-busy');
}
