import { $, esc, fetchJSON, fetchPublicContent, initReveal } from '../core/utils.js';

const ROOT = new URL('../../', import.meta.url);
const u = path => new URL(path, ROOT).href;
const tabSections = ['historia', 'gobierno', 'areas'];
const $home = $('#laborde');
const $panels = tabSections.map(section => $(`#${section}`));
const $governmentHome = $('#gobierno-inicio');
const $governmentViews = [...document.querySelectorAll('#gobierno .government-view:not(#gobierno-inicio)')];
const governmentViews = ['intendenta', 'ejes', 'concejo'];
const sourceTypes = {
  documento: 'Documento',
  publicacion: 'Publicación',
  fotografia: 'Fotografía',
  testimonio: 'Testimonio',
  otra: 'Otra fuente'
};
const verificationLabels = {
  verificado: 'Fuente verificada',
  pendiente: 'Pendiente de verificación',
  demostracion: 'Ejemplo de diseño'
};
const typeLabels = { acontecimiento: 'Acontecimiento', capsula: 'Cápsula histórica' };

function categoryName(id, categories) {
  return categories.find(category => category.id === id)?.nombre || id;
}

function timelineOrder(a, b) {
  const yearA = Number(a.fechaInicio?.slice(0, 4)) || Number(a.ordenCronologico) || Infinity;
  const yearB = Number(b.fechaInicio?.slice(0, 4)) || Number(b.ordenCronologico) || Infinity;
  if (yearA !== yearB) return yearA - yearB;
  if (a.fechaInicio && b.fechaInicio && a.fechaInicio !== b.fechaInicio) return a.fechaInicio.localeCompare(b.fechaInicio);
  return (a.ordenCronologico ? Infinity) - (b.ordenCronologico ? Infinity)
    || a.id.localeCompare(b.id, 'es');
}

function formatDate(value) {
  if (/^\d{4}$/.test(value)) return value;
  const [year, month, day] = value.split('-').map(Number);
  return new Intl.DateTimeFormat('es-AR', {
    day: day ? 'numeric' : undefined,
    month: month ? 'long' : undefined,
    year: 'numeric'
  }).format(new Date(Date.UTC(year, (month || 1) - 1, day || 1, 12)));
}

function dateLabel(item) {
  if (item.periodo) return item.periodo;
  if (!item.fechaInicio) return 'Período sin determinar';
  return item.fechaFin ? `${formatDate(item.fechaInicio)} – ${formatDate(item.fechaFin)}` : formatDate(item.fechaInicio);
}

function dateMarkup(item) {
  if (item.periodo || !item.fechaInicio) return `<p class="history-card__date">${esc(dateLabel(item))}</p>`;
  const end = item.fechaFin ? ` – <time datetime="${esc(item.fechaFin)}">${esc(formatDate(item.fechaFin))}</time>` : '';
  return `<p class="history-card__date"><time datetime="${esc(item.fechaInicio)}">${esc(formatDate(item.fechaInicio))}</time>${end}</p>`;
}

function imageMarkup(item) {
  if (!item.imagen) return '';
  const path = item.imagen.split('/').map(encodeURIComponent).join('/');
  return `<img class="history-card__image" src="${u(`assets/img/${path}`)}" alt="${esc(item.textoAlternativo || item.titulo)}" loading="lazy">`;
}

function sourcesMarkup(sources = []) {
  const references = sources.filter(source => source.referencia);
  if (!references.length) return '';
  return `<div class="history-card__sources"><h4>Fuentes</h4><ul>${references.map(source => `
    <li><span class="badge">${esc(sourceTypes[source.tipo] || sourceTypes.otra)}</span> ${esc(source.referencia)}</li>`).join('')}</ul></div>`;
}

function eventMarkup(item, categories, index) {
  const relevance = item.relevancia === 'principal' ? 'history-card--featured' : '';
  const demo = item.verificacion === 'demostracion' ? 'history-card--demo' : '';
  const category = categoryName(item.categoria, categories);
  return `<li class="history-event reveal ${relevance} ${demo}" data-category="${esc(item.categoria)}">
    <span class="history-event__marker" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
    <article class="history-card">
      ${imageMarkup(item)}
      <div class="history-card__body">
        <p class="history-card__meta">
          <span class="badge">${esc(category)}</span>
          <span class="badge badge--presencial">${esc(typeLabels[item.tipo] || typeLabels.acontecimiento)}</span>
        </p>
        ${dateMarkup(item)}
        <h3>${esc(item.titulo)}</h3>
        <p>${esc(item.descripcion)}</p>
        <p class="history-card__verification ${item.verificacion === 'verificado' ? 'history-card__verification--verified' : ''}">${esc(verificationLabels[item.verificacion] || verificationLabels.pendiente)}</p>
        ${sourcesMarkup(item.fuentes)}
      </div>
    </article>
  </li>`;
}

function renderFilters(items, categories, selectedCategory) {
  const used = [...new Set(items.map(item => item.categoria).filter(Boolean))];
  const options = used.map(id => `<button class="history-filter" type="button" data-category-filter="${esc(id)}" aria-pressed="${selectedCategory === id}">${esc(categoryName(id, categories))}</button>`);
  $('#historia-filtros').innerHTML = [
    `<button class="history-filter" type="button" data-category-filter="" aria-pressed="${!selectedCategory}">Todos</button>`,
    ...options
  ].join('');
}

function renderTimeline(items, categories, selectedCategory = '') {
  const list = selectedCategory ? items.filter(item => item.categoria === selectedCategory) : items;
  const timeline = $('#historia-recorrido');
  renderFilters(items, categories, selectedCategory);
  const preview = $('#historia-demo-aviso').hidden ? '' : ' Ejemplos ficticios de diseño.';
  $('#historia-estado').textContent = (selectedCategory
    ? `${list.length} ${list.length === 1 ? 'acontecimiento' : 'acontecimientos'} en ${categoryName(selectedCategory, categories)}.`
    : `${list.length} ${list.length === 1 ? 'acontecimiento' : 'acontecimientos'} en el recorrido.`) + preview;
  timeline.innerHTML = list.length
    ? list.map((item, index) => eventMarkup(item, categories, index)).join('')
    : '<li class="history-empty"><div class="empty"><h3>No hay acontecimientos en esta categoría</h3><p>Elegí otra categoría para continuar el recorrido.</p></div></li>';
  timeline.removeAttribute('aria-busy');
  initReveal();
}

function documentDownloadLink(item) {
  const file = item.file.split('/').map(encodeURIComponent).join('/');
  return `<a class="ordinance-links__download" href="${esc(u(file))}" download aria-label="Descargar ${esc(item.title)} en PDF">Descargar PDF</a>`;
}

function renderDocumentList(container, items) {
  const sorted = [...items].sort((a, b) => b.year - a.year || a.title.localeCompare(b.title, 'es'));
  container.innerHTML = sorted.length
    ? sorted.map(item => `<li>
        <div><strong>${esc(item.title)}</strong>${item.description ? `<p>${esc(item.description)}</p>` : ''}</div>
        ${documentDownloadLink(item)}
      </li>`).join('')
    : '<li><p class="ordinance-pending">Todavía no hay documentos cargados en esta sección.</p></li>';
}

function renderOrdinances(items) {
  const container = $('#ordenanzas-anios');
  if (!Array.isArray(items)) throw new TypeError('El listado de ordenanzas no tiene un formato válido.');
  const lastYear = Math.max(new Date().getFullYear(), 2026, ...items.map(item => Number(item.year) || 0));
  const years = Array.from({ length: lastYear - 2017 + 1 }, (_, index) => String(lastYear - index));
  const groups = new Map(years.map(year => [year, []]));
  items.forEach(item => {
    if (!groups.has(String(item.year)) || !item.file || !item.title) {
      throw new TypeError('Una ordenanza tiene un año, archivo o título inválido.');
    }
    groups.get(String(item.year)).push(item);
  });
  container.innerHTML = years.map(year => {
    const ordinances = groups.get(year).sort((a, b) => {
      if (a.number && b.number) return Number.parseInt(a.number, 10) - Number.parseInt(b.number, 10);
      if (a.number) return -1;
      if (b.number) return 1;
      return a.title.localeCompare(b.title, 'es');
    });
    const list = ordinances.length
      ? `<ul class="ordinance-links">${ordinances.map(item => {
        const number = item.number
          ? `${esc(item.number.includes('-') ? item.number : `${item.number}-${year.slice(-2)}`)}`
          : '';
        return `<li class="${number ? '' : 'ordinance-links__item--unnumbered'}">
          ${number ? `<span class="ordinance-links__number">${number}</span>` : ''}
          <span class="ordinance-links__title">${esc(item.title)}</span>
          ${documentDownloadLink(item)}
        </li>`;
      }).join('')}</ul>`
      : '<p class="ordinance-pending">No hay documentos cargados para este año.</p>';
    return `<details class="ordinance-year">
      <summary>Año ${year}<span class="ordinance-year__count">${ordinances.length}</span></summary>
      ${list}
    </details>`;
  }).join('');
}

function renderMunicipalDocuments(documents) {
  if (!Array.isArray(documents)) throw new TypeError('El catálogo de documentos municipales no tiene un formato válido.');
  documents.forEach(item => {
    const fileMatch = item && typeof item.file === 'string'
      ? item.file.match(/^assets\/img\/PDFs\/(20\d{2}|2100)\/[^/\\]+\.pdf$/i)
      : null;
    const rootPdf = item && typeof item.file === 'string'
      ? /^assets\/img\/PDFs\/[^/\\]+\.pdf$/i.test(item.file)
      : false;
    const year = Number(item?.year);
    if (!item || !['budget', 'balance', 'ordinance'].includes(item.type) ||
      !Number.isInteger(year) || year < 2017 || year > 2100 || !item.title ||
      (!fileMatch && !(rootPdf && ['budget', 'balance'].includes(item.type))) ||
      (fileMatch && Number(fileMatch[1]) !== year)) {
      throw new TypeError('Hay un documento municipal con datos inválidos.');
    }
  });
  renderDocumentList($('#budget-documents-list'), documents.filter(item => item.type === 'budget'));
  renderDocumentList($('#balance-documents-list'), documents.filter(item => item.type === 'balance'));
  renderOrdinances(documents.filter(item => item.type === 'ordinance'));
}

async function loadMunicipalDocuments() {
  try {
    const data = await fetchPublicContent('site', ROOT);
    renderMunicipalDocuments(data.documentos);
  } catch (error) {
    console.error(error);
    for (const id of ['budget-documents-list', 'balance-documents-list']) {
      $(`#${id}`).innerHTML = '<li><p class="alert alert--danger" role="alert">No se pudieron cargar los documentos. Recargá la página para intentar de nuevo.</p></li>';
    }
    $('#ordenanzas-anios').innerHTML = '<p class="alert alert--danger" role="alert">No se pudieron cargar las ordenanzas. Recargá la página para intentar de nuevo.</p>';
  }
}

function activateSection(hash) {
  const [section, requestedView] = hash.split('/');
  const selected = tabSections.includes(section) ? section : '';
  const selectedView = selected === 'gobierno' && governmentViews.includes(requestedView)
    ? requestedView
    : '';
  $home.hidden = Boolean(selected);
  $panels.forEach(panel => {
    panel.hidden = panel.id !== selected;
  });
  if ($governmentHome) $governmentHome.hidden = Boolean(selectedView);
  $governmentViews.forEach(view => {
    view.hidden = view.id !== `gobierno-${selectedView}`;
  });
  if (selected === 'historia') initReveal();
}

function initSections() {
  addEventListener('hashchange', () => activateSection(location.hash.slice(1)));
  activateSection(location.hash.slice(1));
}

async function boot() {
  initSections();
  loadMunicipalDocuments();
  const timeline = $('#historia-recorrido');
  try {
    const [data, demo] = await Promise.all([
      fetchJSON(u('data/historia.json')),
      fetchJSON(u('data/historia-demo.json'))
    ]);
    const isDemo = !data.acontecimientos.length;
    const items = [...(isDemo ? demo.acontecimientos : data.acontecimientos)].sort(timelineOrder);
    const categories = data.categorias || [];
    $('#historia-demo-aviso').hidden = !isDemo;
    renderTimeline(items, categories);
    $('#historia-filtros').addEventListener('click', event => {
      const button = event.target.closest('[data-category-filter]');
      if (button) renderTimeline(items, categories, button.dataset.categoryFilter);
    });
  } catch (error) {
    console.error(error);
    timeline.innerHTML = '<li class="history-empty"><div class="alert alert--danger" role="alert">No se pudo cargar el archivo histórico. Recargá la página para intentar de nuevo.</div></li>';
    timeline.removeAttribute('aria-busy');
  }
}

boot();
