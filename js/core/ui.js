import { esc } from './utils.js';

/* ---- Toast ---- */
let region;
export function toast(msg, type = 'ok', ms = 3500) {
  if (!region) {
    region = document.createElement('div');
    region.className = 'toasts';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    document.body.append(region);
  }
  const t = document.createElement('div');
  t.className = `toast toast--${type}`;
  t.textContent = msg;
  region.append(t);
  setTimeout(() => t.remove(), ms);
}

/* ---- Modal accesible con <dialog> (foco, Esc y backdrop nativos) ---- */
export function openModal({ title, html = '', actions = [{ label: 'Cerrar', variant: 'ghost' }] }) {
  const d = document.createElement('dialog');
  d.className = 'modal';
  d.setAttribute('aria-labelledby', 'modal-title');
  d.innerHTML = `
    <div class="modal__head">
      <h2 id="modal-title">${esc(title)}</h2>
      <button class="icon-btn" type="button" data-close aria-label="Cerrar ventana">✕</button>
    </div>
    <div class="modal__body">${html}</div>
    <div class="modal__foot">${actions.map((a, i) =>
      `<button class="btn btn--${a.variant || 'primary'}" type="button" data-action="${i}">${esc(a.label)}</button>`).join('')}
    </div>`;
  document.body.append(d);
  d.addEventListener('click', e => {
    if (e.target === d || e.target.closest('[data-close]')) return d.close();
    const b = e.target.closest('[data-action]');
    if (b) { const a = actions[b.dataset.action]; if (a.onClick) a.onClick(d); if (!a.keepOpen) d.close(); }
  });
  d.addEventListener('close', () => d.remove());
  d.showModal();
  return d;
}

/** Modal estándar "Próximamente" para trámites/turnos/pagos aún no habilitados. */
export function comingSoon(nombre = 'Este servicio') {
  return openModal({
    title: 'Próximamente',
    html: `<p><strong>${esc(nombre)}</strong> todavía no está disponible online.</p>
           <p>Mientras tanto, podés hacerlo en la Municipalidad. Revisá los horarios de atención en el pie de la página.</p>`
  });
}

/* ---- Estado de carga en botón ---- */
export async function withBusy(btn, fn) {
  btn.setAttribute('aria-busy', 'true'); btn.disabled = true;
  try { return await fn(); } finally { btn.removeAttribute('aria-busy'); btn.disabled = false; }
}
