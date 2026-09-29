import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './app/App.jsx';
import { initTheme } from './features/theme.js';
import { installGlobalErrorTelemetry } from './services/telemetry.js';
import './styles/tokens.css';
import './components/ui/ui.css';
import './styles/shell.css';
import './styles/subscription.css';
import './styles/motion.css';
import './styles/fb-editor-host.css';
import './styles/fb-editor.css';
import './styles/fb-editor-fixes.css';

initTheme();
installGlobalErrorTelemetry();

// A lazy route chunk 404s when the dev server restarted or a deploy replaced the build this tab
// already loaded. Vite's own dynamic-import() wrapper fires this event before the import() promise
// even rejects into React — reload once instead of letting it surface as a crash.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  let last = 0;
  try { last = Number(sessionStorage.getItem('fb.chunkReloadAt')) || 0; } catch { /* storage blocked */ }
  if (Date.now() - last > 10000) {
    try { sessionStorage.setItem('fb.chunkReloadAt', String(Date.now())); } catch { /* storage blocked */ }
    location.reload();
  }
});

createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);
