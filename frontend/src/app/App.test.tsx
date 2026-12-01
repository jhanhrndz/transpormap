import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { App } from './App';
import { AuthError, authErrorMessage, createLocalSession } from '../auth/localSession';

test('identifies the application as a demo without presenting unavailable actions', () => {
  const html = renderToStaticMarkup(<App />);
  expect(html).toContain('TransporMap');
  expect(html).toContain('demostración');
  expect(html).not.toContain('Crear una cuenta');
});

test('checks the account before rendering the alert workspace', () => {
  const session = { issuer: 'https://identity.example', subject: 'driver-1', accessToken: 'token' };
  const html = renderToStaticMarkup(<App sessionSource={{ getSnapshot: () => session, subscribe: () => () => {} }} />);
  expect(html).toContain('Validando tu cuenta');
  expect(html).not.toContain('Publicar alerta');
  expect(html).toContain('No interactúes con la pantalla mientras conduces');
});

test('checks the refresh cookie before offering access', () => {
  const auth = createLocalSession();
  const html = renderToStaticMarkup(<App sessionSource={auth} authController={auth} />);
  expect(html).toContain('Comprobando sesión…');
  expect(html).not.toContain('Crear una cuenta');
});

test('offers local login and registration once session recovery is resolved', () => {
  const auth = { ...createLocalSession(), getStatus: () => 'ready' as const };
  const html = renderToStaticMarkup(<App sessionSource={auth} authController={auth} apiBaseUrl="https://api.example.test" />);
  expect(html).toContain('Correo electrónico');
  expect(html).toContain('Iniciar sesión');
  expect(html).toContain('Crear una cuenta');
  expect(html).not.toContain('Olvidé mi contraseña');
  expect(html).not.toContain('El acceso a la cuenta aún no está disponible.');
});

test.each([
  [401, 'Correo o contraseña incorrectos'],
  [403, 'no tiene permiso'],
  [429, 'Espera 15 segundos'],
  [503, 'servidor no está disponible'],
])('maps access status %i to a distinct action', (status, message) => {
  expect(authErrorMessage(new AuthError(status, 15))).toContain(message);
});
