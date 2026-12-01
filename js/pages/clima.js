import { $, esc } from '../core/utils.js';
import { weatherIcon, weatherLabel, windDirection } from '../modules/clima.js';

const API_URL = 'https://api.open-meteo.com/v1/forecast?latitude=-33.156&longitude=-62.850'
  + '&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_direction_10m,surface_pressure'
  + '&hourly=temperature_2m,precipitation_probability,weather_code'
  + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,uv_index_max,sunrise,sunset'
  + '&timezone=America%2FArgentina%2FCordoba&forecast_days=7';
const CACHE_KEY = 'laborde:clima-completo';
const TTL = 10 * 60 * 1000;
const HOURS = 12;

const app = $('#clima-app');
const updated = $('#clima-actualizado');
const refresh = $('#clima-actualizar');

const round = (value, decimals = 0) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return decimals ? number.toFixed(decimals) : String(Math.round(number));
};
const cap = text => text.charAt(0).toUpperCase() + text.slice(1);
const hourOf = iso => String(iso || '').slice(11, 16);
const dayName = (iso, index) => index === 0 ? 'Hoy' : index === 1 ? 'Mañana'
  : cap(new Intl.DateTimeFormat('es-AR', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`)));
const dayDate = iso => new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' })
  .format(new Date(`${iso}T12:00:00Z`));

function validWeather(data) {
  return data && data.current && Array.isArray(data.daily?.time) && Array.isArray(data.daily?.weather_code)
    && Array.isArray(data.hourly?.time) && Number.isFinite(Number(data.current.temperature_2m));
}

function firstHourIndex(hourly, currentTime) {
  const target = `${String(currentTime).slice(0, 13)}:00`;
  const index = hourly.time.findIndex(time => time >= target);
  return index < 0 ? Math.max(0, hourly.time.length - HOURS) : index;
}

async function getWeather(force) {
  let cached = null;
  try { cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null'); } catch { /* sin caché */ }
  if (!force && cached?.data && Date.now() - cached.at < TTL) return cached.data;

  try {
    const response = await fetch(API_URL, { cache: 'no-store', headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Open-Meteo respondió HTTP ${response.status}.`);
    const data = await response.json();
    if (!validWeather(data)) throw new Error('La respuesta del servicio meteorológico no tiene el formato esperado.');
    try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data })); } catch { /* ok */ }
    return data;
  } catch (error) {
    if (cached?.data && validWeather(cached.data)) return { ...cached.data, stale: true };
    throw error;
  }
}

function metaItem(label, value) {
  return `<div><dt>${esc(label)}</dt><dd>${value}</dd></div>`;
}

function render(data) {
  const current = data.current;
  const daily = data.daily;
  const hourly = data.hourly;
  const start = firstHourIndex(hourly, current.time);
  const hours = hourly.time.slice(start, start + HOURS);

  app.innerHTML = `
    <section class="weather-hero" aria-labelledby="clima-ahora">
      <div class="weather-hero__main">
        <h2 id="clima-ahora" class="weather-hero__title">Ahora</h2>
        <div class="weather-current">
          <span class="weather-current__icon">${weatherIcon(current.weather_code)}</span>
          <span class="weather-current__temp">${round(current.temperature_2m)}°</span>
          <span class="weather-current__label">${esc(weatherLabel(current.weather_code))}
            <small>Sensación de ${round(current.apparent_temperature)}°</small>
          </span>
        </div>
        <dl class="weather-meta">
          ${metaItem('Máx.', `${round(daily.temperature_2m_max[0])}°`)}
          ${metaItem('Mín.', `${round(daily.temperature_2m_min[0])}°`)}
          ${metaItem('Lluvia', `${round(daily.precipitation_probability_max[0])}%`)}
          ${metaItem('Viento', `${round(current.wind_speed_10m)} km/h ${esc(windDirection(current.wind_direction_10m))}`)}
          ${metaItem('Humedad', `${round(current.relative_humidity_2m)}%`)}
          ${metaItem('Presión', `${round(current.surface_pressure)} hPa`)}
          ${metaItem('Amanecer', hourOf(daily.sunrise?.[0]))}
          ${metaItem('Atardecer', hourOf(daily.sunset?.[0]))}
        </dl>
      </div>
    </section>

    <section class="weather-block" aria-labelledby="clima-horas-title">
      <h2 id="clima-horas-title">Próximas horas</h2>
      <ul class="weather-hours">
        ${hours.map((time, index) => {
          const i = start + index;
          const rain = hourly.precipitation_probability[i];
          return `<li class="weather-hour">
            <time datetime="${esc(time)}">${index === 0 ? 'Ahora' : hourOf(time)}</time>
            <span class="weather-hour__icon">${weatherIcon(hourly.weather_code[i])}</span>
            <strong>${round(hourly.temperature_2m[i])}°</strong>
            <span class="weather-hour__rain">${rain == null ? '—' : `${round(rain)}%`}<span class="sr-only"> de lluvia</span></span>
          </li>`;
        }).join('')}
      </ul>
    </section>

    <section class="weather-block" aria-labelledby="clima-dias-title">
      <h2 id="clima-dias-title">Próximos 7 días</h2>
      <div class="weather-days">
        ${daily.time.map((time, i) => `<article class="card weather-day${i === 0 ? ' weather-day--today' : ''}" aria-labelledby="clima-dia-${i}">
          <div class="weather-day__head">
            <div>
              <h3 id="clima-dia-${i}">${esc(dayName(time, i))}</h3>
              <time datetime="${esc(time)}">${dayDate(time)}</time>
            </div>
            <span class="weather-day__icon">${weatherIcon(daily.weather_code[i])}</span>
          </div>
          <p class="weather-day__label">${esc(weatherLabel(daily.weather_code[i]))}</p>
          <p class="weather-day__temps"><strong>${round(daily.temperature_2m_max[i])}°</strong><span>${round(daily.temperature_2m_min[i])}°</span></p>
          <dl class="weather-day__meta">
            ${metaItem('Lluvia', `${round(daily.precipitation_probability_max[i])}%`)}
            ${metaItem('Viento', `${round(daily.wind_speed_10m_max[i])} km/h`)}
            ${metaItem('UV', `${round(daily.uv_index_max[i], 1)}`)}
          </dl>
        </article>`).join('')}
      </div>
    </section>
    ${data.stale ? '<p class="weather-note" role="status">No pudimos actualizar los datos ahora. Mostramos la última consulta disponible.</p>' : ''}`;
}

function renderError() {
  app.innerHTML = `<div class="alert alert--danger" role="alert">
    <div><strong>No pudimos cargar el clima.</strong><br>Revisá la conexión e intentá de nuevo en unos minutos.</div>
    <button class="btn btn--ghost btn--sm" type="button" id="clima-reintentar">Reintentar</button>
  </div>`;
  $('#clima-reintentar')?.addEventListener('click', () => load(true));
  updated.textContent = '';
}

async function load(force = false) {
  app.setAttribute('aria-busy', 'true');
  if (refresh) {
    refresh.disabled = true;
    refresh.setAttribute('aria-busy', 'true');
  }
  try {
    const data = await getWeather(force);
    render(data);
    updated.textContent = data.stale
      ? 'Mostrando la última consulta guardada.'
      : `Actualizado a las ${hourOf(data.current.time)}.`;
  } catch (error) {
    console.error('No se pudo cargar el clima completo.', error);
    renderError();
  } finally {
    app.removeAttribute('aria-busy');
    if (refresh) {
      refresh.disabled = false;
      refresh.removeAttribute('aria-busy');
    }
  }
}

refresh?.addEventListener('click', () => load(true));
load();
