export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const esc = (s = '') =>
  String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Escapa el texto y convierte `--!> algo <--` en un marcador visible <mark class="todo">. */
export const withTodo = (s = '') =>
  esc(s).replace(/--!&gt;\s*(.*?)\s*&lt;--/g, '<mark class="todo">$1</mark>');

export function isMunicipalNews(item) {
  const value = typeof item === 'object' && item !== null ? item.categoria : item;
  const category = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  return ['municipal', 'municipales', 'municipalidad', 'obras'].includes(category);
}

export const store = {
  get(k, fallback = null) { try { return localStorage.getItem(k) ?? fallback; } catch { return fallback; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* modo privado */ } }
};

export async function fetchJSON(url, options = {}) {
  const res = await fetch(url, { cache: 'no-cache', ...options });
  if (!res.ok) throw new Error(`No se pudo cargar ${url} (${res.status})`);
  return res.json();
}

/** Uses the PHP API when available and static JSON as a read-only fallback. */
export async function fetchPublicContent(area, root = new URL('../../', import.meta.url)) {
  const safeArea = encodeURIComponent(area);
  const url = new URL(`api/content.php?area=${safeArea}`, root);
  try {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`No se pudo cargar ${url} (${response.status})`);
    return await response.json();
  } catch {
    return fetchJSON(new URL(`data/${safeArea}.json`, root));
  }
}

/** Aparición suave al hacer scroll (respeta prefers-reduced-motion vía CSS). */
export function initReveal() {
  const els = $$('.reveal');
  if (!('IntersectionObserver' in window)) return els.forEach(e => e.classList.add('is-in'));
  const io = new IntersectionObserver(entries => entries.forEach(en => {
    if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); }
  }), { threshold: .12 });
  els.forEach(e => io.observe(e));
}
