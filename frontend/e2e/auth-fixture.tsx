import { createRoot } from 'react-dom/client';
import { App } from '../src/app/App';
import type { AuthController } from '../src/auth/localSession';
import type { AuthSession } from '../src/auth/session';

let snapshot: AuthSession | null = null;
const listeners = new Set<() => void>();
const fixture = { failSignOut: false, signInForTest };

function notify() {
  for (const listener of listeners) listener();
}

function signInForTest() {
  snapshot = { issuer: 'https://identity.example.test', subject: 'driver-1', accessToken: 'test-token' };
  notify();
}

const auth: AuthController = {
  getSnapshot: () => snapshot,
  subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); },
  getStatus: () => 'ready',
  async restore() {},
  async signIn() { signInForTest(); },
  async signUp() { signInForTest(); },
  async signOut() {
    if ((window as typeof window & typeof fixture).failSignOut) throw new Error('Temporary sign-out failure');
    snapshot = null;
    notify();
  },
};

Object.assign(window, fixture);
createRoot(document.getElementById('root')!).render(<App sessionSource={auth} authController={auth} apiBaseUrl={location.origin} />);
