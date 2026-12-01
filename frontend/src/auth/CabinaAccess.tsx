import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CabinaButton, CabinaField, CabinaPanel, CabinaStatus } from '../design/Cabina';
import { authErrorMessage, type AuthController, type AuthStatus } from './localSession';
import './cabina-access.css';

type Theme = 'light' | 'dark';

export function CabinaAccess({ auth, status, theme, onThemeChange, cleanupNotice, onDismissNotice }: {
  auth?: AuthController;
  status: AuthStatus;
  theme: Theme;
  onThemeChange: () => void;
  cleanupNotice: string;
  onDismissNotice: () => void;
}) {
  return <div className="cabina-access cabina-tokens" data-cabina-theme={theme}>
    <a className="cabina-skip" href="#inicio">Ir al contenido</a>
    <header className="cabina-access-bar">
      <div className="cabina-access-container cabina-access-bar-content">
        <a className="cabina-brand" href="#inicio" aria-label="TransporMap, inicio">
          <svg viewBox="0 0 36 44" aria-hidden="true">
            <path fill="currentColor" d="M2 15a16 16 0 0 1 32 0c0 10-11 22-16 28C13 37 2 25 2 15Z" />
            <path fill="var(--cabina-primary-ink)" d="M8 10h20v5h-7v13h-6V15H8z" />
          </svg>
          <span>TransporMap</span>
        </a>
        <CabinaButton onClick={onThemeChange} aria-label={`Cambiar a modo ${theme === 'dark' ? 'claro' : 'oscuro'}`}>
          Modo {theme === 'dark' ? 'claro' : 'oscuro'}
        </CabinaButton>
      </div>
    </header>
    <main className="cabina-access-container cabina-access-main" id="inicio" tabIndex={-1}>
      {cleanupNotice && <div className="cabina-access-notice">
        <CabinaStatus state="error">{cleanupNotice}</CabinaStatus>
        <CabinaButton onClick={onDismissNotice}>Entendido</CabinaButton>
      </div>}
      <div className="cabina-access-form">
        {auth && status === 'ready' ? <Credentials auth={auth} />
          : auth ? <SessionCheck auth={auth} status={status} />
          : <CabinaStatus state="empty">El acceso a la cuenta aún no está disponible.</CabinaStatus>}
      </div>
    </main>
    <footer className="cabina-access-container cabina-access-footer">
      <span>Detente en un lugar seguro antes de reportar.</span>
      <span>Datos sintéticos de demostración</span>
    </footer>
  </div>;
}

function SessionCheck({ auth, status }: { auth: AuthController; status: AuthStatus }) {
  if (status === 'loading') {
    return <CabinaStatus state="loading" skeleton>Comprobando sesión…</CabinaStatus>;
  }
  const message = status === 'limited' ? 'Demasiados intentos. Espera un minuto antes de reintentar.'
    : status === 'forbidden' ? 'El servidor rechazó la validación de tu sesión. Vuelve a comprobar el acceso.'
    : 'El servidor no está disponible. Revisa tu conexión.';
  return <CabinaPanel labelledBy="cabina-session-title">
    <h1 id="cabina-session-title">No se pudo comprobar la sesión</h1>
    <div className="cabina-credentials">
      <CabinaStatus state="error">{message}</CabinaStatus>
      <CabinaButton onClick={() => void auth.restore()}>Reintentar</CabinaButton>
    </div>
  </CabinaPanel>;
}

function Credentials({ auth }: { auth: AuthController }) {
  const [status, setStatus] = useState<'ready' | 'loading' | 'success'>('ready');
  const [error, setError] = useState('');
  const [register, setRegister] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const changedView = useRef(false);
  const busy = status !== 'ready';

  useEffect(() => {
    if (changedView.current) heading.current?.focus();
  }, [register]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const email = String(values.get('email') ?? '');
    const password = String(values.get('password') ?? '');
    setStatus('loading');
    setError('');
    try {
      if (register) await auth.signUp(email, password, String(values.get('alias') ?? ''));
      else await auth.signIn(email, password);
      setStatus('success');
    } catch (failure) {
      setError(authErrorMessage(failure));
      setStatus('ready');
    }
  }

  return <CabinaPanel labelledBy="cabina-credentials-title">
    <h1 id="cabina-credentials-title" ref={heading} tabIndex={-1}>{register ? 'Crea tu cuenta en TransporMap' : 'Inicia sesión en TransporMap'}</h1>
    <p className="cabina-credentials-intro">{register ? 'Registra tu acceso como transportista.' : 'Consulta y reporta alertas de carretera.'}</p>
    <form className="cabina-credentials" onSubmit={submit}>
      <fieldset disabled={busy}>
        {register && <CabinaField label="Alias" name="alias" autoComplete="nickname" minLength={2} maxLength={80} required />}
        <CabinaField label="Correo electrónico" name="email" type="email" maxLength={254} autoComplete="username" required />
        <CabinaField key={register ? 'register' : 'login'} label="Contraseña" name="password" type="password"
          autoComplete={register ? 'new-password' : 'current-password'} minLength={register ? 12 : undefined} maxLength={128}
          hint={register ? 'Usa al menos 12 caracteres.' : undefined} required />
      </fieldset>
      {status === 'loading' && <CabinaStatus state="loading">{register ? 'Creando cuenta…' : 'Comprobando credenciales…'}</CabinaStatus>}
      {status === 'success' && <CabinaStatus state="success">Acceso verificado. Abriendo TransporMap…</CabinaStatus>}
      {error && <CabinaStatus state="error">{error}</CabinaStatus>}
      <div className="cabina-credentials-actions">
        <CabinaButton type="submit" variant="primary" disabled={busy}>{register ? 'Crear cuenta' : 'Iniciar sesión'}</CabinaButton>
        <CabinaButton disabled={busy} onClick={() => {
          changedView.current = true;
          setRegister(current => !current);
          setError('');
        }}>{register ? 'Volver a iniciar sesión' : 'Crear una cuenta'}</CabinaButton>
      </div>
    </form>
  </CabinaPanel>;
}
