import { $, esc, withTodo, store } from './utils.js';
import { toast } from './ui.js';

const ico = {
  menu: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  close: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'
};

const SIZES = [['', 'normal'], ['lg', 'grande'], ['xl', 'muy grande']];

export function applySavedTextSize() {
  const v = store.get('laborde:text', '');
  if (v) document.documentElement.dataset.text = v;
}

export function renderHeader(site, root, page) {
  const link = n => `<a href="${new URL(n.href, root).href}"${n.id === page ? ' aria-current="page"' : ''}>${esc(n.label)}</a>`;
  const tramites = new URL('tramites.html', root).href;
  $('#site-header').outerHTML = `
  <header class="site-header" id="site-header">
    <div class="container site-header__bar">
      <a class="brand" href="${new URL('index.html', root).href}" aria-label="${esc(site.nombre)}, ir al inicio">
        <img src="${new URL('assets/img/logo.webp', root).href}" alt="" width="34" height="44">
        <span class="brand__txt"><small>Municipalidad de</small><strong>Laborde</strong></span>
      </a>
      <nav class="nav" aria-label="Principal">${site.nav.map(link).join('')}</nav>
      <div class="header-actions">
        <button class="icon-btn" type="button" id="text-size" aria-label="Cambiar tamaño de texto" title="Tamaño de texto"><span aria-hidden="true" style="font-weight:800">A<small>A</small></span></button>
        <a class="btn btn--accent btn--sm header-cta--mobile" href="${tramites}">Trámites</a>
        <a class="btn btn--primary header-cta--desktop" href="${tramites}">Trámites online</a>
        <button class="icon-btn menu-toggle" type="button" id="menu-toggle" aria-expanded="false" aria-controls="mobile-menu" aria-label="Abrir menú">${ico.menu}</button>
      </div>
    </div>
    <nav class="mobile-menu" id="mobile-menu" aria-label="Menú móvil" hidden>${site.nav.map(link).join('')}</nav>
  </header>`;
  initHeader();
}

function initHeader() {
  const header = $('#site-header'), btn = $('#menu-toggle'), menu = $('#mobile-menu');
  const setOpen = open => {
    menu.hidden = !open;
    btn.setAttribute('aria-expanded', open);
    btn.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
    btn.innerHTML = open ? ico.close : ico.menu;
  };
  btn.addEventListener('click', () => setOpen(menu.hidden));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { setOpen(false); btn.focus(); } });
  menu.addEventListener('click', e => { if (e.target.closest('a')) setOpen(false); });
  matchMedia('(min-width: 80rem)').addEventListener('change', e => e.matches && setOpen(false));
  addEventListener('scroll', () => header.classList.toggle('is-scrolled', scrollY > 8), { passive: true });

  $('#text-size').addEventListener('click', () => {
    const cur = document.documentElement.dataset.text || '';
    const next = SIZES[(SIZES.findIndex(s => s[0] === cur) + 1) % SIZES.length];
    if (next[0]) document.documentElement.dataset.text = next[0]; else delete document.documentElement.dataset.text;
    store.set('laborde:text', next[0]);
    toast(`Texto ${next[1]}`, 'info', 1800);
  });
}

export function renderFooter(site, root) {
  const u = p => new URL(p, root).href;
  const c = site.contacto;
  $('#site-footer').outerHTML = `
  <footer class="site-footer" id="site-footer">
    <div class="container">
      <div class="site-footer__grid">
        <div>
          <img class="site-footer__logo" src="${u('assets/img/logo.webp')}" alt="Escudo de la Municipalidad de Laborde" width="49" height="64">
          <h2>${esc(site.nombre)}</h2>
          <p>${esc(site.lema)}</p>
          <ul aria-label="Redes sociales">${site.redes.map(r => `<li><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.nombre)}<span class="sr-only"> (se abre en otra pestaña)</span></a></li>`).join('')}</ul>
        </div>
        <div>
          <h2>Contacto</h2>
          <ul>
            <li>${withTodo(c.direccion)}</li>
            <li>Tel.: ${withTodo(c.telefono)}</li>
            <li>${withTodo(c.email)}</li>
          </ul>
          <h2 style="margin-top:1rem">Horarios de atención</h2>
          <p>${withTodo(c.horarios)}</p>
        </div>
        <div>
          <h2>Enlaces rápidos</h2>
          <ul>${[...site.nav.slice(1, 6), ...site.footerLinks].map(n => `<li><a href="${u(n.href)}">${esc(n.label)}</a></li>`).join('')}</ul>
        </div>
        <div>
          <h2>Emergencias</h2>
          <ul>${site.emergencias.map(e => `<li>${esc(e.nombre)}: <a href="tel:${esc(e.tel)}"><strong>${esc(e.tel)}</strong></a></li>`).join('')}</ul>
        </div>
      </div>
      <div class="site-footer__legal">
        <span>Municipalidad de Laborde — Córdoba, Argentina</span>
        <span>© ${new Date().getFullYear()}</span>
      </div>
    </div>
  </footer>`;
}
