(() => {
  const key = 'laborde:theme-preference';
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.append(meta);
  }
  const root = document.documentElement;
  const valid = new Set(['system', 'light', 'dark']);
  let preference = 'system';
  let transitionTimer;

  try {
    const saved = localStorage.getItem(key);
    if (valid.has(saved)) preference = saved;
  } catch { /* La preferencia sigue el sistema si el almacenamiento está bloqueado. */ }

  const syncThemeColor = () => {
    const dark = preference === 'dark' || (preference === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    if (meta) meta.content = dark ? '#17131b' : '#482563';
  };
  const apply = (value, animate = false) => {
    preference = valid.has(value) ? value : 'system';
    if (animate) {
      root.classList.add('theme-transitioning');
      clearTimeout(transitionTimer);
      transitionTimer = setTimeout(() => root.classList.remove('theme-transitioning'), 220);
    }
    root.dataset.theme = preference;
    syncThemeColor();
  };

  apply(preference);
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', syncThemeColor);

  document.addEventListener('change', event => {
    if (event.target?.id !== 'theme-preference') return;
    apply(event.target.value, true);
    try { localStorage.setItem(key, preference); } catch { /* El cambio vale durante esta visita. */ }
  });

  document.addEventListener('site-header-ready', () => {
    const select = document.querySelector('#theme-preference');
    if (select) select.value = preference;
  });
})();
