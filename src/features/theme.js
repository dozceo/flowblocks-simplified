const SETTINGS_KEY = 'fb.settings';

function readTheme() {
  try {
    const settings = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    return settings.theme;
  } catch (_) {
    return undefined;
  }
}

function applyTheme() {
  const theme = readTheme();
  if (theme === 'light' || theme === 'dark') document.documentElement.setAttribute('data-theme', theme);
  else document.documentElement.removeAttribute('data-theme');
}

/**
 * Keeps the shell in sync with the theme preference set inside the legacy
 * workspace's Settings dialog (stored under `fb.settings.theme`). The iframe
 * and the shell share one origin, so writes there fire a `storage` event here.
 */
export function initTheme() {
  applyTheme();
  window.addEventListener('storage', (event) => {
    if (!event.key || event.key === SETTINGS_KEY) applyTheme();
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
}
