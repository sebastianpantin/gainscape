import './zod-config.ts';
import './pwa/install.ts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { reloadOnChunkLoadError } from './pwa/chunk-reload.ts';
import { registerServiceWorker } from './pwa/register-service-worker.ts';
import './styles/tokens.css';
import './styles/app.css';

reloadOnChunkLoadError();
registerServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
