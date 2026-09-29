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

createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);
