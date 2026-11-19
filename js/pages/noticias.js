import { $, esc, fetchPublicContent, initReveal, isMunicipalNews, withTodo } from '../core/utils.js';

const ROOT = new URL('../../', import.meta.url);
const url = path => new URL(path, ROOT).href;
let allNews = [];

const formatDate = value => {
  const [year, month, day] = String(value || '').split('-').map(Number);
  if (!year || !month || !day) return '';
  return new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, day, 12)));
};
function imageUrl(name) {
  if (typeof name !== 'string' || !/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*\.(?:jpe?g|png|webp|avif)$/i.test(name)) return '';
  return url(`assets/img/noticias/${name.split('/').map(encodeURIComponent).join('/')}`);
}
function videoUrl(name) {
  if (typeof name !== 'string' || !/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*\.(?:mp4|webm|mov)$/i.test(name)) return '';
  return url(`assets/media/noticias/${name.split('/').map(encodeURIComponent).join('/')}`);
}
const cardImage = (item, className = '') => {
  const src = imageUrl(item.imagen);
  return src ? `<img class="news-card__image ${className}" src="${src}" alt="${esc(item.titulo)}" loading="lazy">` : '<div class="news-card__placeholder" aria-hidden="true"></div>';
};
const articleHref = item => url(`noticias.html?noticia=${encodeURIComponent(item.id)}`);

function renderArchive() {
  const list = allNews.filter(isMunicipalNews)
    .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  $('#news-count').textContent = `${list.length} ${list.length === 1 ? 'noticia' : 'noticias'}`;
  $('#news-list').setAttribute('aria-busy', 'false');
  $('#news-list').innerHTML = list.length ? list.map(item => `
    <article class="news-card">
      <a class="news-card__link" href="${articleHref(item)}" aria-label="Leer: ${esc(item.titulo)}">
        ${cardImage(item)}
        <div class="news-card__body"><p class="news__meta"><span class="badge">Municipales</span><time datetime="${esc(item.fecha)}">${formatDate(item.fecha)}</time></p>
          <h2>${esc(item.titulo)}</h2><p>${withTodo(item.resumen || '')}</p><span class="text-link">Leer noticia completa <span aria-hidden="true">→</span></span>
        </div>
      </a>
    </article>`).join('') : '<div class="empty"><h2>Todavía no hay noticias municipales</h2><p>Cuando haya novedades para mostrar, aparecerán acá.</p></div>';
  initReveal();
}
function renderArticle(item) {
  const body = String(item.contenido || '').trim();
  const paragraphs = body ? body.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean) : [];
  const gallery = [...new Set([...(Array.isArray(item.imagenes) ? item.imagenes : [])])].map(imageUrl).filter(Boolean);
  const videos = [...new Set([...(Array.isArray(item.videos) ? item.videos : [])])].map(videoUrl).filter(Boolean);
  const cover = imageUrl(item.imagen);
  const images = gallery.filter(src => src !== cover);
  document.title = `${item.titulo} — Noticias de Laborde`;
  const description = document.querySelector('meta[name="description"]');
  if (description) description.content = String(item.resumen || '').slice(0, 155);
  $('#news-archive').hidden = true;
  const article = $('#news-article');
  article.hidden = false;
  article.innerHTML = `
    <a class="news-article__back" href="${url('noticias.html')}">← Volver al archivo de noticias</a>
    <header class="news-article__header"><p class="news__meta"><span class="badge">Municipales</span><time datetime="${esc(item.fecha)}">${formatDate(item.fecha)}</time></p>
      <h1>${esc(item.titulo)}</h1>${item.resumen ? `<p class="news-article__summary">${withTodo(item.resumen)}</p>` : ''}</header>
    ${cover ? `<figure class="news-article__cover"><img src="${cover}" alt="${esc(item.titulo)}"></figure>` : ''}
    <div class="news-article__body">${paragraphs.length ? paragraphs.map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('') : `<p>${withTodo(item.resumen || '')}</p><p class="news-article__incomplete">El desarrollo completo de esta noticia todavía no fue cargado.</p>`}</div>
    ${images.length ? `<section class="news-gallery" aria-label="Imágenes de la noticia">${images.map((src, i) => `<figure><img src="${src}" alt="${esc(item.titulo)}${images.length > 1 ? `, imagen ${i + 1}` : ''}" loading="lazy"></figure>`).join('')}</section>` : ''}
    ${videos.length ? `<section class="news-videos" aria-label="Videos de la noticia">${videos.map((src, i) => `<figure><video controls preload="metadata" playsinline aria-label="Video ${i + 1}: ${esc(item.titulo)}"><source src="${src}"></video></figure>`).join('')}</section>` : ''}
    <footer class="news-article__footer"><a class="btn btn--ghost" href="${url('noticias.html')}">Ver todas las noticias</a></footer>`;
}

fetchPublicContent('noticias', ROOT).then(data => {
  allNews = Array.isArray(data.noticias) ? data.noticias.filter(isMunicipalNews) : [];
  const requestedId = new URLSearchParams(location.search).get('noticia');
  const article = requestedId ? allNews.find(item => String(item.id) === requestedId) : null;
  if (article) renderArticle(article);
  else renderArchive();
}).catch(error => {
  console.error('No se pudieron cargar las noticias.', error);
  $('#news-list').innerHTML = '<div class="alert alert--danger" role="alert">No pudimos cargar las noticias. Recargá la página para intentar de nuevo.</div>';
  $('#news-list').setAttribute('aria-busy', 'false');
});
