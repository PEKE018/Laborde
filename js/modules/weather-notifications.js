const TOKEN_KEY = 'laborde:weather-push-token';
const ENABLED_KEY = 'laborde:weather-push-enabled';
const CHOICE_KEY = 'laborde:notification-preferences-choice';
const DEFAULT_API_BASE = window.location.origin;

const readLocal = key => {
  try { return localStorage.getItem(key); } catch { return null; }
};

const saveLocal = (key, value) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* El navegador puede bloquear localStorage. */ }
};

const urlBase64ToUint8Array = base64String => {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) output[i] = rawData.charCodeAt(i);
  return output;
};

const pushConfig = () => {
  const cfg = globalThis.LABORDE_PUSH_CONFIG || {};
  return {
    apiBaseUrl: (cfg.apiBaseUrl || DEFAULT_API_BASE).replace(/\/$/, ''),
    vapidPublicKey: cfg.vapidPublicKey || ''
  };
};

export async function initWeatherNotifications({ openButton, dialog, choice, saveButton, laterButton, status, autoPrompt = false }) {
  if (!openButton || !dialog || !choice || !saveButton || !laterButton || !status) return;

  // Keep preferences accessible even if service-worker setup is slow or unavailable.
  openButton.disabled = false;
  const cfg = pushConfig();
  const configured = Boolean(cfg.apiBaseUrl && cfg.vapidPublicKey);
  let compatible = window.isSecureContext && 'serviceWorker' in navigator &&
    'Notification' in window && 'PushManager' in window;
  let registration = null;
  let subscription = null;
  let enabled = false;

  const permissionDenied = () => 'Notification' in window && Notification.permission === 'denied';

  const renderDialog = (resetChoice = false) => {
    if (resetChoice) choice.checked = enabled;
    choice.disabled = !enabled && (!configured || !compatible || permissionDenied());
    saveButton.disabled = !enabled && choice.checked && (!configured || !compatible || permissionDenied());
    saveButton.textContent = enabled
      ? (choice.checked ? 'Guardar preferencias' : 'Cancelar suscripción')
      : (choice.checked ? 'Activar pronóstico diario' : 'Guardar elección');

    if (enabled) {
      status.textContent = 'La suscripción al pronóstico diario está activa. Podés cancelarla cuando quieras.';
    } else if (!compatible) {
      status.textContent = 'Este navegador o dispositivo no admite notificaciones web push.';
    } else if (!configured) {
      status.textContent = 'La suscripción estará disponible cuando termine la configuración del servicio.';
    } else if (permissionDenied()) {
      status.textContent = 'Las notificaciones están bloqueadas para este sitio. Podés habilitarlas en la configuración del navegador.';
    } else {
      status.textContent = 'Si aceptás, vas a recibir el pronóstico diario de Laborde. El permiso del navegador se solicita al activar.';
    }
  };

  const openDialog = () => {
    renderDialog(true);
    if (!dialog.open) dialog.showModal();
  };

  openButton.addEventListener('click', openDialog);
  choice.addEventListener('change', () => renderDialog());
  laterButton.addEventListener('click', () => {
    if (!readLocal(CHOICE_KEY)) saveLocal(CHOICE_KEY, 'declined');
    dialog.close();
  });
  dialog.querySelector('[data-accessibility-close]')?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (!readLocal(CHOICE_KEY)) saveLocal(CHOICE_KEY, 'declined');
  });

  if (compatible) {
    try {
      const serviceWorkerUrl = new URL('../../service-worker.js', import.meta.url);
      registration = await navigator.serviceWorker.register(serviceWorkerUrl, { scope: '/' });
      subscription = await registration.pushManager.getSubscription();
      enabled = Boolean(subscription);
      if (enabled) {
        saveLocal(ENABLED_KEY, 'true');
        saveLocal(TOKEN_KEY, subscription.endpoint);
        saveLocal(CHOICE_KEY, 'accepted');
      } else {
        saveLocal(ENABLED_KEY, null);
        saveLocal(TOKEN_KEY, null);
      }
    } catch (error) {
      compatible = false;
      console.error('No se pudo preparar el servicio de notificaciones.', error);
    }
  }

  saveButton.addEventListener('click', async () => {
    saveButton.disabled = true;
    saveButton.setAttribute('aria-busy', 'true');
    try {
      if (!choice.checked) {
        if (enabled) {
          const current = await registration?.pushManager.getSubscription();
          const endpoint = current?.endpoint || subscription?.endpoint || readLocal(TOKEN_KEY);
          if (endpoint) {
            const response = await fetch(`${cfg.apiBaseUrl}/api/unsubscribe.php`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ endpoint })
            });
            if (!response.ok) throw new Error('No se pudo cancelar la suscripción en el servidor.');
          }
          if (current) await current.unsubscribe();
          enabled = false;
          subscription = null;
          saveLocal(ENABLED_KEY, null);
          saveLocal(TOKEN_KEY, null);
        }
        saveLocal(CHOICE_KEY, 'declined');
        status.textContent = 'Preferencias guardadas. No recibirás el pronóstico diario.';
        dialog.close();
        return;
      }

      if (enabled) {
        saveLocal(CHOICE_KEY, 'accepted');
        status.textContent = 'Tus preferencias están guardadas.';
        dialog.close();
        return;
      }

      if (!configured || !compatible || !registration) {
        renderDialog();
        return;
      }

      const permission = Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission();
      if (permission !== 'granted') {
        status.textContent = permission === 'denied'
          ? 'Las notificaciones están bloqueadas para este sitio. Habilitalas en la configuración del navegador.'
          : 'No se concedió permiso. Podés elegir de nuevo cuando quieras.';
        return;
      }

      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(cfg.vapidPublicKey)
      });
      const payload = subscription.toJSON();
      try {
        const response = await fetch(`${cfg.apiBaseUrl}/api/subscribe.php`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!response.ok) throw new Error('No se pudo guardar la suscripción en el servidor.');
      } catch (error) {
        await subscription.unsubscribe();
        subscription = null;
        throw error;
      }

      enabled = true;
      saveLocal(ENABLED_KEY, 'true');
      saveLocal(TOKEN_KEY, payload.endpoint);
      saveLocal(CHOICE_KEY, 'accepted');
      status.textContent = 'Listo. Recibirás el pronóstico diario de Laborde.';
      dialog.close();
    } catch (error) {
      console.error('No se pudieron guardar las preferencias de notificaciones.', error);
      status.textContent = 'No pudimos guardar tu elección. Revisá la conexión e intentá nuevamente.';
    } finally {
      saveButton.removeAttribute('aria-busy');
      renderDialog();
    }
  });

  renderDialog(true);
  if (autoPrompt && configured && compatible && !enabled && !readLocal(CHOICE_KEY) && !permissionDenied()) {
    openDialog();
  }
}
