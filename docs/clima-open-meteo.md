# Clima con Open-Meteo — paso a paso

Open-Meteo es gratuita, **no necesita cuenta ni API key** y permite llamadas desde el navegador (CORS habilitado). Uso no comercial gratuito; para uso institucional intensivo conviene revisar sus condiciones en open-meteo.com.

## Cómo está armado
- Módulo: `js/modules/clima.js`. La home lo llama con `renderClima(elemento)`.
- Ubicación de Laborde: constantes `LAT` y `LON` (-33.156, -62.850). Se pueden ajustar.
- Pide: temperatura actual, código de clima, viento, y del día: máxima, mínima y probabilidad de lluvia.
- **Caché** de 15 minutos en `sessionStorage` para no repetir llamadas.
- **Si falla** la conexión: muestra datos de ejemplo con la etiqueta "Datos de ejemplo" y un botón *Reintentar*.

## Probarlo
1. Abrí en el navegador: `https://api.open-meteo.com/v1/forecast?latitude=-33.156&longitude=-62.850&current=temperature_2m,weather_code&timezone=America%2FArgentina%2FCordoba`
2. Deberías ver un JSON con `current.temperature_2m`.
3. Levantá el sitio con Live Server y abrí `index.html`: la tarjeta "Clima" debe mostrar la temperatura real.
4. Para probar el fallback, desconectá internet y recargá.

## Cambiar datos que se muestran
Agregá variables a `current=` o `daily=` en `URL_API` (lista en open-meteo.com/en/docs) y sumalas en `getClima()` y `view()`.

## Traducción de códigos
`CODES` en `clima.js` convierte los códigos WMO (0 = despejado, 61 = lluvia, 95 = tormenta…) a emoji y texto en español.

## Al migrar a hosting propio
No hay que cambiar nada: la llamada sale del navegador del vecino. Si el hosting tiene política CSP, permití `https://api.open-meteo.com` en `connect-src`.
