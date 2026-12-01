import { esc, fetchJSON } from '../core/utils.js';

// Coordenadas de Laborde (tomadas del mapa de festivaldelmalambo.com.ar)
const LAT = -33.156, LON = -62.850;
const URL_API = `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}` +
  `&current=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m` +
  `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
  `&timezone=America%2FArgentina%2FCordoba&forecast_days=1`;
const TTL = 15 * 60 * 1000;

const CODES = [
  [[0], 'sun', 'Despejado'], [[1, 2], 'partly-cloudy', 'Parcialmente nublado'], [[3], 'cloud', 'Nublado'],
  [[45, 48], 'fog', 'Niebla'], [[51, 53, 55, 56, 57], 'drizzle', 'Llovizna'],
  [[61, 63, 65, 66, 67, 80, 81, 82], 'rain', 'Lluvia'], [[71, 73, 75, 77, 85, 86], 'snow', 'Nieve'],
  [[95, 96, 99], 'storm', 'Tormenta']
];
const desc = c => (CODES.find(([l]) => l.includes(c)) || [0, 'thermometer', 'Sin datos']).slice(1);
const ICONS = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>',
  'partly-cloudy': '<path d="M12 3v2m6.36.64-1.42 1.42M21 13h-2M5 13H3m4.05-5.95L5.64 5.64"/><path d="M7 17h10a3.5 3.5 0 0 0 .2-7 5.5 5.5 0 0 0-10.5 1.5A2.8 2.8 0 0 0 7 17z"/>',
  cloud: '<path d="M6.5 18h10a4 4 0 0 0 .2-8 6 6 0 0 0-11.4 1.7A3.2 3.2 0 0 0 6.5 18z"/>',
  fog: '<path d="M6.5 13h10a3.5 3.5 0 0 0 .2-7 5.5 5.5 0 0 0-10.5 1.5A2.8 2.8 0 0 0 6.5 13zM4 17h16M6 20h12"/>',
  drizzle: '<path d="M6.5 14h10a3.5 3.5 0 0 0 .2-7 5.5 5.5 0 0 0-10.5 1.5A2.8 2.8 0 0 0 6.5 14zM9 17l-.5 1m6-1-.5 1"/>',
  rain: '<path d="M6.5 13h10a3.5 3.5 0 0 0 .2-7 5.5 5.5 0 0 0-10.5 1.5A2.8 2.8 0 0 0 6.5 13zM8 16l-1 3m6-3-1 3m6-3-1 3"/>',
  snow: '<path d="M6.5 12h10a3.5 3.5 0 0 0 .2-7 5.5 5.5 0 0 0-10.5 1.5A2.8 2.8 0 0 0 6.5 12zM9 15v5m-2-1 4-3m0 3-4-3m10-1v5m-2-1 4-3m0 3-4-3"/>',
  storm: '<path d="M6.5 13h10a3.5 3.5 0 0 0 .2-7 5.5 5.5 0 0 0-10.5 1.5A2.8 2.8 0 0 0 6.5 13z"/><path d="m13 14-3 5h3l-1 3 4-6h-3l1-2"/>',
  thermometer: '<path d="M14 14.76V5a2 2 0 0 0-4 0v9.76a4 4 0 1 0 4 0z"/><path d="M12 11v6"/>'
};
const dir = d => ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(d / 45) % 8];

export const weatherLabel = code => desc(code)[1];
export const weatherIcon = code => {
  const [icon] = desc(code);
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg>`;
};
export const windDirection = dir;

// Datos de ejemplo si la API no responde
const EJEMPLO = { temp: 23, code: 0, max: 27, min: 14, lluvia: 10, viento: 12, dir: 'NE', ejemplo: true };

async function getClima() {
  try {
    const cached = JSON.parse(sessionStorage.getItem('laborde:clima') || 'null');
    if (cached && Date.now() - cached.t < TTL) return cached.d;
  } catch { /* sin caché */ }
  const j = await fetchJSON(URL_API);
  const d = {
    temp: Math.round(j.current.temperature_2m), code: j.current.weather_code,
    max: Math.round(j.daily.temperature_2m_max[0]), min: Math.round(j.daily.temperature_2m_min[0]),
    lluvia: j.daily.precipitation_probability_max[0], viento: Math.round(j.current.wind_speed_10m), dir: dir(j.current.wind_direction_10m)
  };
  try { sessionStorage.setItem('laborde:clima', JSON.stringify({ t: Date.now(), d })); } catch { /* ok */ }
  return d;
}

const view = d => {
  const [icon, texto] = desc(d.code);
  return `
    <p class="clima__now"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg><span>${d.temp}°</span></p>
    <p class="clima__txt">${esc(texto)}</p>
    <dl class="clima__meta">
      <div><dt>Máx.</dt><dd>${d.max}°</dd></div><div><dt>Mín.</dt><dd>${d.min}°</dd></div>
      <div><dt>Lluvia</dt><dd>${d.lluvia}%</dd></div><div><dt>Viento</dt><dd>${d.viento} km/h ${esc(d.dir)}</dd></div>
    </dl>
    <a class="clima__link" href="clima.html">Ver clima completo <span aria-hidden="true">→</span></a>
    ${d.ejemplo ? '<p class="badge badge--soon">Datos de ejemplo</p>' : ''}`;
};

export async function renderClima(el) {
  el.setAttribute('aria-busy', 'true');
  el.innerHTML = '<div class="skeleton" style="height:3rem;width:50%"></div><div class="skeleton" style="height:1rem"></div><div class="skeleton" style="height:4rem"></div>';
  try { el.innerHTML = view(await getClima()); }
  catch (e) {
    console.warn('Clima no disponible, se muestran datos de ejemplo', e);
    el.innerHTML = view(EJEMPLO) + '<button class="btn btn--ghost btn--sm" type="button" data-retry>Reintentar</button>';
    el.querySelector('[data-retry]').onclick = () => renderClima(el);
  }
  el.removeAttribute('aria-busy');
}
