import { createRoot } from 'react-dom/client';
import { App } from '../src/app/App';
import type { AuthSession } from '../src/auth/session';

let snapshot: AuthSession | null = { issuer: 'https://identity.example.test', subject: 'driver-1', accessToken: 'test-token' };
const listeners = new Set<() => void>();
const source = { getSnapshot: () => snapshot, subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); } };
Object.assign(window, { signOutForTest: () => { snapshot = null; listeners.forEach(listener => listener()); } });
createRoot(document.getElementById('root')!).render(<App sessionSource={source} apiBaseUrl={location.origin} />);
