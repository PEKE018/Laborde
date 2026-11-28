import { $, esc, withTodo } from './utils.js';

const ico = {
  menu: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  close: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'
};

const navigationItems = site => {
  const items = site.nav
    .filter(item => item.id !== 'donaciones')
    .map(item => item.id === 'tramites' ? { ...item, id: 'hospital', label: 'Hospital y áreas de salud', href: 'hospital.html' } : item);
  if (!items.some(item => item.href === 'tramites.html')) items.push({ id: 'tramites', label: 'Trámites', href: 'tramites.html' });
  return items;
};

export function renderHeader(site, root, page) {
  const link = n => `<a href="${new URL(n.href, root).href}"${n.id === 'tramites' ? ' class="nav__cta"' : ''}${n.id === page ? ' aria-current="page"' : ''}>${esc(n.label)}</a>`;
  const siteNav = navigationItems(site);
  const primaryNav = siteNav;
  $('#site-header').outerHTML = `
  <header class="site-header" id="site-header">
    <div class="container site-header__bar">
      <a class="brand" href="${new URL('index.html', root).href}" aria-label="${esc(site.nombre)}, ir al inicio">
        <img class="brand__logo" src="${new URL('assets/img/LogoSinFondo.png', root).href}" alt="" width="34" height="44">
        <span class="brand__txt"><small>Municipalidad de</small><strong>Laborde</strong></span>
      </a>
      <nav class="nav" aria-label="Principal">${primaryNav.map(link).join('')}</nav>
      <div class="header-actions">
        <button class="icon-btn accessibility-toggle" id="accessibility-preferences-button" type="button" aria-label="Accesibilidad y preferencias" aria-haspopup="dialog" aria-controls="accessibility-preferences-dialog" title="Accesibilidad y preferencias"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="8" r="1.2"/><path d="M12 10.5v7M8 12h8M9.5 19l2.5-4 2.5 4"/></svg></button>
        <button class="icon-btn menu-toggle" type="button" id="menu-toggle" aria-expanded="false" aria-controls="mobile-menu" aria-label="Abrir menú">${ico.menu}</button>
      </div>
    </div>
    <nav class="mobile-menu" id="mobile-menu" aria-label="Menú móvil" hidden>${primaryNav.map(link).join('')}</nav>
    <dialog id="accessibility-preferences-dialog" class="modal accessibility-modal" aria-labelledby="accessibility-preferences-title">
      <div class="modal__head">
        <h2 id="accessibility-preferences-title">Accesibilidad y preferencias</h2>
        <button class="icon-btn" type="button" data-accessibility-close aria-label="Cerrar ventana">×</button>
      </div>
      <div class="modal__body">
        <div class="field accessibility-theme">
          <label for="theme-preference">Apariencia</label>
          <select class="input" id="theme-preference" name="theme">
            <option value="system">Según el dispositivo</option>
            <option value="light">Modo claro</option>
            <option value="dark">Modo oscuro</option>
          </select>
          <p class="hint">Al elegir el dispositivo, el sitio sigue la preferencia de tema de tu sistema.</p>
        </div>
        <hr class="accessibility-divider">
        <p class="notification-modal__eyebrow">Notificaciones</p>
        <fieldset class="notification-choice">
          <legend>¿Qué información querés recibir?</legend>
          <label for="daily-weather-choice">
            <input id="daily-weather-choice" type="checkbox">
            <span><strong>Clima de Laborde</strong><small>Recibí el pronóstico diario a las 13:00.</small></span>
          </label>
        </fieldset>
        <p id="notification-preferences-status" class="notification-modal__status" role="status" aria-live="polite"></p>
        <p class="notification-modal__future">Las notificaciones son opcionales y podés cancelar la suscripción cuando quieras.</p>
      </div>
      <div class="modal__foot">
        <button id="notification-preferences-later" class="btn btn--ghost" type="button">Ahora no</button>
        <button id="notification-preferences-save" class="btn btn--primary" type="button">Guardar preferencias</button>
      </div>
    </dialog>
  </header>`;
  initHeader();
  document.dispatchEvent(new CustomEvent('site-header-ready', { detail: { page } }));
}

function initHeader() {
  const header = $('#site-header'), btn = $('#menu-toggle'), menu = $('#mobile-menu');
  let menuOpen = false;
  let previousScrollY = scrollY;
  let lastHeaderToggleY = scrollY;
  const setOpen = open => {
    menuOpen = Boolean(open);
    menu.hidden = !menuOpen;
    btn.setAttribute('aria-expanded', String(menuOpen));
    btn.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
    btn.innerHTML = menuOpen ? ico.close : ico.menu;
    if (menuOpen) header.classList.remove('is-hidden');
  };
  btn.addEventListener('click', () => setOpen(!menuOpen));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && menuOpen) { setOpen(false); btn.focus(); } });
  document.addEventListener('click', e => {
    if (menuOpen && !e.composedPath().includes(header)) setOpen(false);
  });
  menu.addEventListener('click', e => { if (e.target.closest('a')) setOpen(false); });
  header.addEventListener('focusin', () => header.classList.remove('is-hidden'));
  const desktopNav = matchMedia('(min-width: 80rem)');
  const closeOnDesktop = e => { if (e.matches) setOpen(false); };
  if (desktopNav.addEventListener) desktopNav.addEventListener('change', closeOnDesktop);
  else desktopNav.addListener?.(closeOnDesktop);
  addEventListener('scroll', () => {
    const currentScrollY = scrollY;
    const scrollDelta = currentScrollY - previousScrollY;
    header.classList.toggle('is-scrolled', currentScrollY > 8);
    // Mantener el header visible en teléfonos evita que el menú parezca intermitente.
    if (!desktopNav.matches || currentScrollY < 80 || menuOpen || document.activeElement === header || header.contains(document.activeElement)) {
      header.classList.remove('is-hidden');
      lastHeaderToggleY = currentScrollY;
    } else if (Math.abs(currentScrollY - lastHeaderToggleY) > 12) {
      header.classList.toggle('is-hidden', scrollDelta > 0);
      lastHeaderToggleY = currentScrollY;
    }
    previousScrollY = currentScrollY;
  }, { passive: true });
}

export function renderFooter(site, root) {
  const u = p => new URL(p, root).href;
  const c = site.contacto;
  const footerNav = navigationItems(site);
  const contacts = Array.isArray(c.sedes) && c.sedes.length
    ? site.contacto.sedes.map(office => {
      const phone = office.telefono || office.tel || '';
      const details = [
        office.direccion ? `<li>${esc(office.direccion)}</li>` : '',
        phone ? `<li>Tel.: ${office.tel ? `<a href="tel:${esc(office.tel)}"><strong>${esc(phone)}</strong></a>` : `<strong>${esc(phone)}</strong>`}</li>` : '',
        office.email ? `<li>Email: <a href="mailto:${esc(office.email)}">${esc(office.email)}</a></li>` : '',
        office.horarios ? `<li>Atención: ${esc(office.horarios)}</li>` : ''
      ].filter(Boolean).join('');
      return `
      <section class="site-footer__contact-site">
        <h3>${esc(office.nombre)}</h3>
        <ul>${details}</ul>
      </section>`;
    }).join('')
    : `<ul>
        <li>${withTodo(c.direccion)}</li>
        <li>Tel.: ${withTodo(c.telefono)}</li>
        <li>${withTodo(c.email)}</li>
      </ul>
      <h3>Horarios de atención</h3>
      <p>${withTodo(c.horarios)}</p>`;
  $('#site-footer').outerHTML = `
  <footer class="site-footer" id="site-footer">
    <div class="container">
      <div class="site-footer__grid">
        <div>
          <img class="site-footer__logo" src="${u('assets/img/LogoSinFondo.png')}" alt="Escudo de la Municipalidad de Laborde" width="49" height="64">
          <h2>${esc(site.nombre)}</h2>
          <p>${esc(site.lema)}</p>
          <ul aria-label="Redes sociales">${site.redes.map(r => `<li><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.nombre)}<span class="sr-only"> (se abre en otra pestaña)</span></a></li>`).join('')}</ul>
        </div>
        <details class="site-footer__disclosure">
          <summary>Contacto</summary>
          <div class="site-footer__disclosure-content">
            ${contacts}
          </div>
        </details>
        <details class="site-footer__disclosure">
          <summary>Enlaces rápidos</summary>
          <ul class="site-footer__disclosure-content">${[...footerNav.slice(1, 6), ...site.footerLinks].map(n => `<li><a href="${u(n.href)}">${esc(n.label)}</a></li>`).join('')}</ul>
        </details>
        <details class="site-footer__disclosure">
          <summary>Emergencias</summary>
          <ul class="site-footer__disclosure-content">${site.emergencias.map(e => `<li>${esc(e.nombre)}: <a href="tel:${esc(e.tel)}"><strong>${esc(e.tel)}</strong></a></li>`).join('')}</ul>
        </details>
      </div>
      <div class="site-footer__legal">
        <span>Municipalidad de Laborde — Córdoba, Argentina</span>
        <span>© ${new Date().getFullYear()}</span>
      </div>
    </div>
  </footer>`;
}
