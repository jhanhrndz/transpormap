import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { createLocalSession } from './auth/localSession';
import { ServerWakeGate } from './app/ServerWakeGate';

const root = document.getElementById('root');
if (!root) throw new Error('No se encontró el elemento raíz de la aplicación.');

const auth = createLocalSession(fetch, window);
let restoring = false;
function restore() {
  if (restoring) return;
  restoring = true;
  void auth.restore();
}
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/service-worker.js').catch(() => {});
}
createRoot(root).render(
  <StrictMode>
    <ServerWakeGate onReady={restore}>
      <App sessionSource={auth} authController={auth} apiBaseUrl={window.location.origin} />
    </ServerWakeGate>
  </StrictMode>,
);
