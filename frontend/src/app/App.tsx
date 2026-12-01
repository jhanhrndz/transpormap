import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { createAlertsApi, ApiError, type Alert, type AlertFilters, type Profile } from '../api/alerts';
import { prepareAlert, type AlertDraft } from '../alerts/prepareAlert';
import { createSubmissionStore, type StoredSubmission } from '../alerts/submissionStore';
import { createBrowserSubmissionLock } from '../alerts/submissionLock';
import { createSubmissionCoordinator } from '../alerts/submissionCoordinator';
import { processPhoto } from '../alerts/processPhoto';
import { unavailableSession, type AuthSession, type SessionSource } from '../auth/session';
import type { AuthController, AuthStatus } from '../auth/localSession';
import { CabinaAccess } from '../auth/CabinaAccess';
import { AlertMap } from '../map/AlertMap';
import { AlertLocationPicker, type LocationPoint } from '../map/AlertLocationPicker';
import { devicePosition, withinColombiaOutline } from '../map/mapLocation';
import { createOfflineAccessStore, offlineRevocationKey, OFFLINE_ACCESS_WINDOW_MS, type OfflineSnapshot } from '../offline/offlineAccess';
import './app.css';
import './alert-feed.css';
import { AlertCard } from '../alerts/AlertCard';
import { AlertDetailsDialog } from '../alerts/AlertDetailsDialog';
import { NavigationIcon } from './NavigationIcon';
import './workspace-shell.css';
import { AlertFeedLayout } from './AlertFeedLayout';
import './moderation-feedback.css';

const RequestTransport = createContext<typeof fetch | undefined>(undefined);
const authReady = (): AuthStatus => 'ready';

export function App({ sessionSource = unavailableSession, authController, apiBaseUrl }: { sessionSource?: SessionSource; authController?: AuthController; apiBaseUrl?: string }) {
  const session = useSyncExternalStore(sessionSource.subscribe, sessionSource.getSnapshot, sessionSource.getSnapshot);
  const authStatus = useSyncExternalStore(sessionSource.subscribe, authController?.getStatus ?? authReady, authController?.getStatus ?? authReady);
  const [signOutInProgress, setSignOutInProgress] = useState(false);
  const [cleanupNotice, setCleanupNotice] = useState('');
  const [accountProfile, setAccountProfile] = useState<{ ownerKey: string; profile: Profile | null }>();
  const ownerKey = session && JSON.stringify([session.issuer, session.subject]);
  const currentProfile = accountProfile?.ownerKey === ownerKey ? accountProfile.profile : null;
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = window.localStorage.getItem('transpormap-theme');
      if (saved === 'light' || saved === 'dark') return saved;
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch { return 'light'; }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const color = theme === 'dark' ? '#171d1c' : '#f4f7f6';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
    try { window.localStorage.setItem('transpormap-theme', theme); } catch {}
  }, [theme]);
  const toggleTheme = () => setTheme(current => current === 'dark' ? 'light' : 'dark');
  if (!session && !signOutInProgress) return <CabinaAccess auth={authController} status={authStatus} theme={theme}
    onThemeChange={toggleTheme} cleanupNotice={cleanupNotice} onDismissNotice={() => setCleanupNotice('')} />;

  return <RequestTransport value={sessionSource.request}>
    <a className="workspace-skip" href="#inicio" onClick={event => {
      event.preventDefault();
      (document.getElementById('workspace-content') ?? document.getElementById('inicio'))?.focus();
    }}>Ir al contenido</a>
    <header className="topbar topbar-authenticated workspace-topbar">
      <a className="brand" href="#map" aria-label="TransporMap, mapa"><img className="brand-mark" src="/icons/transpormap-icon.svg" alt="" /><strong>TransporMap</strong></a>
      <p className="safety desktop-safety"><strong>Por tu seguridad:</strong> no interactúes con la pantalla mientras conduces.</p>
      <div className="topbar-tools">
        <button className="theme-toggle" type="button" onClick={toggleTheme} aria-label={`Cambiar a modo ${theme === 'dark' ? 'claro' : 'oscuro'}`}>{theme === 'dark' ? '☼ Claro' : '◐ Oscuro'}</button>
        {session && authController && <SignOut key={ownerKey} auth={authController} session={session} profile={currentProfile}
          onFinishing={setSignOutInProgress} onCleanupFailure={setCleanupNotice} />}
      </div>
    </header>
    <main className="shell authenticated-shell" id="inicio" tabIndex={-1}>
      <p className="safety"><strong>Por tu seguridad:</strong> No interactúes con la pantalla mientras conduces. Detente en un lugar seguro.</p>
      {cleanupNotice && <p role="alert">{cleanupNotice} <button className="text-button" type="button" onClick={() => setCleanupNotice('')}>Entendido</button></p>}
      {signOutInProgress ? <section className="entry" role="status"><h1>Cerrando sesión</h1><p>Limpiando la copia privada y aplicando la decisión sobre los reportes guardados.</p></section> :
        session && <AccountGate key={ownerKey} session={session} sessionSource={sessionSource} apiBaseUrl={apiBaseUrl} onAccountProfile={setAccountProfile} />}
    </main>
  </RequestTransport>;
}

function AccountGate({ session, sessionSource, apiBaseUrl, onAccountProfile }: {
  session: AuthSession; sessionSource: SessionSource; apiBaseUrl?: string;
  onAccountProfile: (identity: { ownerKey: string; profile: Profile | null }) => void;
}) {
  const transport = useContext(RequestTransport);
  const [state, setState] = useState<'loading' | 'ready' | 'offline' | 'expired' | 'denied' | 'error'>('loading');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [offlineSnapshot, setOfflineSnapshot] = useState<OfflineSnapshot | null>(null);
  const [attempt, setAttempt] = useState(0);
  const gateGeneration = useRef(0);
  const owner = { issuer: session.issuer, subject: session.subject };
  const ownerKey = JSON.stringify([owner.issuer, owner.subject]);
  useEffect(() => { onAccountProfile({ ownerKey, profile }); }, [onAccountProfile, ownerKey, profile]);
  const offlineStore = useMemo(() => typeof indexedDB === 'undefined' ? null : createOfflineAccessStore(), []);
  const denyAccess = useCallback(async () => {
    gateGeneration.current++;
    await offlineStore?.clear({ issuer: session.issuer, subject: session.subject }).catch(() => {});
    setProfile(null); setOfflineSnapshot(null); setState('denied');
  }, [offlineStore, session.issuer, session.subject]);
  const showRevokedAccess = useCallback(() => { gateGeneration.current++; setProfile(null); setOfflineSnapshot(null); setState('denied'); }, []);
  const expireOfflineAccess = useCallback(() => { setProfile(null); setOfflineSnapshot(null); setState('expired'); }, []);
  const revalidate = useCallback(() => { setState('loading'); setAttempt(value => value + 1); }, []);
  useEffect(() => {
    const key = offlineRevocationKey(owner);
    const onStorage = (event: StorageEvent) => { if (event.key === key && event.newValue !== null) showRevokedAccess(); };
    const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('transpormap-offline-access');
    if (channel) channel.onmessage = event => { if (event.data?.type === 'revoked' && event.data.key === key) showRevokedAccess(); };
    window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener('storage', onStorage); channel?.close(); };
  }, [owner.issuer, owner.subject, showRevokedAccess]);
  useEffect(() => {
    let active = true;
    const generation = gateGeneration.current;
    Promise.resolve().then(async () => {
      const validationMark = offlineStore ? await offlineStore.captureValidationMark(owner).catch(() => JSON.stringify([offlineStore.revocationMark(owner), ''])) : '';
      if (!active || generation !== gateGeneration.current) return null;
      if (!apiBaseUrl) throw new Error('La API no está configurada.');
      const value = await createAlertsApi(apiBaseUrl, transport).profile(session.accessToken);
      return { validationMark, value };
    }).then(async result => {
      if (!active || generation !== gateGeneration.current || !result) return;
      const { validationMark, value } = result;
      if (!offlineStore) { setProfile(value); setOfflineSnapshot(null); setState('ready'); return; }
      let accepted = false;
      let validationStorageFailed = false;
      try { accepted = await offlineStore.recordValidation(owner, value, new Date(), validationMark); }
      catch { validationStorageFailed = true; }
      if (!active || generation !== gateGeneration.current) return;
      if ((!accepted && !validationStorageFailed) || (validationStorageFailed && offlineStore.revocationMark(owner).split('|').some(Boolean))) { await denyAccess(); return; }
      const saved = validationStorageFailed ? undefined : await offlineStore.read(owner).catch(() => undefined);
      if (active && generation === gateGeneration.current) { setProfile(value); setOfflineSnapshot(saved ?? null); setState('ready'); }
    }).catch(async error => {
      if (!active || generation !== gateGeneration.current) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        await denyAccess(); return;
      }
      const saved = await offlineStore?.read(owner).catch(() => undefined);
      if (!active || generation !== gateGeneration.current) return;
      if (saved) { setProfile(saved.profile); setOfflineSnapshot(saved); setState('offline'); }
      else setState('error');
    });
    return () => { active = false; };
  }, [apiBaseUrl, session.accessToken, attempt, owner.issuer, owner.subject, offlineStore, denyAccess]);
  if ((state === 'ready' || state === 'offline') && profile) return <>
    <Workspace session={session} sessionSource={sessionSource} apiBaseUrl={apiBaseUrl} profile={profile} onProfileSaved={setProfile} profileAlias={profile.alias} profileRole={profile.role} offlineMode={state === 'offline'} offlineSnapshot={offlineSnapshot} onOfflineSnapshot={setOfflineSnapshot} onOfflineExpired={expireOfflineAccess} onDenied={denyAccess} onRevalidate={revalidate} />
  </>;
  if (state === 'denied') return <section className="entry" role="alert"><h1>Tu cuenta no tiene permiso</h1><p>Cierra sesión desde la barra superior e inicia con otra cuenta, o vuelve a comprobar el acceso.</p><button className="secondary" type="button" onClick={revalidate}>Reintentar comprobación</button></section>;
  if (state === 'expired') return <section className="entry" role="alert"><h1>La sesión offline venció</h1><p>Conéctate a internet y vuelve a validar la cuenta para consultar datos y enviar reportes guardados.</p><button className="secondary" onClick={() => { setState('loading'); setAttempt(value => value + 1); }}>Reintentar validación</button></section>;
  if (state === 'error') return <section className="entry" role="alert"><h1>No se pudo validar la cuenta</h1><p>El servicio no está disponible o no está configurado.</p><button className="secondary" onClick={() => setAttempt(value => value + 1)}>Reintentar</button></section>;
  return <section className="entry"><p role="status">Validando tu cuenta…</p></section>;
}

function ProfileSettings({ session, profile, apiBaseUrl, onSaved, onDenied, onComplete }: { session: AuthSession; profile: Profile; apiBaseUrl?: string; onSaved: (profile: Profile) => void; onDenied: () => void; onComplete: (message: string) => void }) {
  const transport = useContext(RequestTransport);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const alias = String(new FormData(form).get('alias') ?? '');
    setBusy(true); setMessage('');
    try {
      if (!apiBaseUrl) throw new Error();
      const updated = await createAlertsApi(apiBaseUrl, transport).updateAlias(session.accessToken, alias);
      onSaved(updated); setMessage('Alias actualizado.'); onComplete('Alias actualizado.');
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) { onDenied(); return; }
      setMessage(error instanceof ApiError && error.status === 400 ? 'El alias no cumple las reglas de validación.' : 'No se confirmó la actualización. Revisa la conexión y vuelve a intentarlo.');
    }
    finally { setBusy(false); }
  }
  return <section className="profile-settings" aria-labelledby="profile-title"><h2 id="profile-title">Tu perfil</h2><form onSubmit={save}>
    <label>Alias visible en tus publicaciones<input name="alias" defaultValue={profile.alias} minLength={2} maxLength={80} required /></label>
    <button className="secondary" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar alias'}</button>
    {message && <p role="status">{message}</p>}
  </form></section>;
}

function SignOut({ auth, session, profile, onFinishing, onCleanupFailure }: {
  auth: AuthController; session: AuthSession; profile: Profile | null;
  onFinishing: (value: boolean) => void; onCleanupFailure: (message: string) => void;
}) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState<StoredSubmission[] | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (pending && dialog && !dialog.open) dialog.showModal();
    else if (!pending && dialog?.open) dialog.close();
  }, [pending]);
  async function finishSignOut(discard: boolean) {
    setError('');
    onFinishing(true);
    try {
      const owner = { issuer: session.issuer, subject: session.subject };
      await auth.signOut();
      await createOfflineAccessStore().clear(owner);
      if (discard) await createSubmissionStore().discardPending(owner);
      setPending(null);
    } catch {
      if (auth.getSnapshot() === null) {
        onCleanupFailure('La sesión se cerró, pero no se pudo completar la limpieza local. Los reportes que no se descartaron siguen aislados por cuenta y podrás revisarlos al volver a iniciar sesión.');
        setPending(null);
      } else setError('No se pudo cerrar sesión. Conservamos los reportes y la sesión; vuelve a intentarlo.');
    } finally { onFinishing(false); }
  }
  async function beginSignOut() {
    setError('');
    try {
      const records = await createSubmissionStore().listPending({ issuer: session.issuer, subject: session.subject });
      if (records.length) { setPending(records); return; }
      await finishSignOut(false);
    } catch { await finishSignOut(false); }
  }
  const uncertainCount = pending?.filter(record => record.status === 'uncertain' || record.photoStatus === 'uncertain').length ?? 0;
  return <div>
    <details className="account-menu" onKeyDown={event => {
      if (event.key === 'Escape' && event.currentTarget.open && !dialogRef.current?.open) {
        event.preventDefault();
        event.currentTarget.open = false;
        event.currentTarget.querySelector('summary')?.focus();
      }
    }}>
      <summary aria-label={profile ? `Cuenta de ${profile.alias}` : 'Cuenta'}><NavigationIcon name="profile" /></summary>
      <div className="account-menu-actions">
        {profile && <div className="account-menu-identity"><strong>{profile.alias}</strong><span>{profile.role === 'admin' ? 'Moderador' : 'Transportista'}</span></div>}
        <button className="secondary" type="button" onClick={() => void beginSignOut()}>Cerrar sesión</button>
        {error && !pending && <p role="alert">{error}</p>}
      </div>
    </details>
    {pending && <dialog ref={dialogRef} aria-labelledby="signout-title" className="signout-dialog" onCancel={() => setPending(null)}>
      <h2 id="signout-title">Cerrar sesión</h2>
      <p>{pending.length} {pending.length === 1 ? 'reporte pendiente' : 'reportes pendientes'} de esta cuenta. Puedes conservarlos para recuperarlos al volver a iniciar sesión o descartarlos ahora.</p>
      {uncertainCount > 0 && <p role="alert">{uncertainCount} {uncertainCount === 1 ? 'reporte tiene' : 'reportes tienen'} resultado incierto. El servidor pudo haberlos recibido; descartarlos borra la copia local y no retira una alerta que ya se hubiera publicado.</p>}
      {error && <p role="alert">{error}</p>}
      <button className="primary" type="button" onClick={() => void finishSignOut(false)}>Cerrar sesión y conservar pendientes</button>
      <button className="secondary" type="button" onClick={() => void finishSignOut(true)}>Descartar pendientes y cerrar sesión</button>
      <button className="secondary" type="button" onClick={() => setPending(null)}>Cancelar</button>
    </dialog>}
  </div>;
}

type WorkspaceSection = 'overview' | 'map' | 'alerts' | 'mine' | 'moderation' | 'profile';

function sectionFromUrl(role: Profile['role']): WorkspaceSection {
  const requested = typeof window === 'undefined' ? '' : window.location.hash.slice(1);
  const sections: WorkspaceSection[] = role === 'admin'
    ? ['overview', 'map', 'alerts', 'mine', 'moderation', 'profile']
    : ['map', 'alerts', 'mine', 'profile'];
  return sections.includes(requested as WorkspaceSection) ? requested as WorkspaceSection : role === 'admin' ? 'overview' : 'map';
}

function Workspace({ session, sessionSource, apiBaseUrl, profile, onProfileSaved, profileAlias, profileRole, offlineMode, offlineSnapshot, onOfflineSnapshot, onOfflineExpired, onDenied, onRevalidate }: {
  session: AuthSession; sessionSource: SessionSource; apiBaseUrl?: string; profile: Profile; onProfileSaved: (profile: Profile) => void; profileAlias: string; profileRole: Profile['role'];
  offlineMode: boolean; offlineSnapshot: OfflineSnapshot | null; onOfflineSnapshot: (snapshot: OfflineSnapshot | null) => void;
  onOfflineExpired: () => void; onDenied: () => void; onRevalidate: () => void;
}) {
  const transport = useContext(RequestTransport);
  const [activeSection, setActiveSection] = useState<WorkspaceSection>(() => sectionFromUrl(profileRole));
  const previousSection = useRef<WorkspaceSection>(activeSection);
  const composerDialog = useRef<HTMLDialogElement>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [listState, setListState] = useState<'loading' | 'ready' | 'error' | 'denied'>('loading');
  const [version, setVersion] = useState(0);
  const [sending, setSending] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [message, setMessage] = useState('');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const [nearbyCenter, setNearbyCenter] = useState<{ latitude: number; longitude: number } | null>(null);



  const [filters, setFilters] = useState<AlertFilters>({});
  const [pending, setPending] = useState<StoredSubmission[] | null>(null);
  const [storageError, setStorageError] = useState(false);
  const [locating, setLocating] = useState(false);
  const [reportPoint, setReportPoint] = useState<LocationPoint | null>(null);
  const [mapAlert, setMapAlert] = useState<{ id: string; trigger: HTMLButtonElement } | null>(null);
  const mapCenter = useRef<LocationPoint | null>(null);
  const composerRequest = useRef(0);

  useEffect(() => {
    composerRequest.current++;
    if (activeSection !== 'map') mapCenter.current = null;
    setMapAlert(null);
    composerDialog.current?.close();
    window.scrollTo(0, 0);
  }, [activeSection]);

  useEffect(() => {
    const syncSection = () => {
      const section = sectionFromUrl(profileRole);
      setActiveSection(current => {
        if (current !== section) previousSection.current = current;
        return section;
      });
      if (window.location.hash !== `#${section}`) {
        const url = new URL(window.location.href);
        url.hash = section;
        window.history.replaceState(null, '', url);
      }
    };
    window.addEventListener('hashchange', syncSection);
    window.addEventListener('popstate', syncSection);
    syncSection();
    return () => {
      window.removeEventListener('hashchange', syncSection);
      window.removeEventListener('popstate', syncSection);
    };
  }, [profileRole]);

  function navigate(section: WorkspaceSection, preserveMessage = false) {
    if (section !== activeSection) previousSection.current = activeSection;
    setActiveSection(section);
    if (window.location.hash !== `#${section}`) window.location.hash = section;
    setMobileMenuOpen(false);
    if (!preserveMessage) setMessage('');
  }

  function returnAfterAction() {
    if (composerDialog.current?.open) {
      composerDialog.current.close();
      return;
    }
    const destination = previousSection.current;
    previousSection.current = activeSection;
    setActiveSection(destination);
    if (window.location.hash !== `#${destination}`) window.location.hash = destination;
    setMobileMenuOpen(false);
  }

  async function openComposer() {
    const dialog = composerDialog.current;
    if (!dialog || dialog.open) return;
    const request = ++composerRequest.current;
    const center = activeSection === 'map' ? mapCenter.current : null;
    const device = center ? null : await devicePosition(true);
    if (request !== composerRequest.current || !dialog.isConnected || dialog.open) return;
    const locations = alerts.flatMap(({ location }) => location && withinColombiaOutline(location) ? [location] : []);
    const average = locations.length ? {
      latitude: locations.reduce((sum, point) => sum + point.latitude, 0) / locations.length,
      longitude: locations.reduce((sum, point) => sum + point.longitude, 0) / locations.length,
    } : null;
    const fallback = average && withinColombiaOutline(average) ? average : locations[0] ?? null;
    setReportPoint(center ?? (device && withinColombiaOutline(device) ? device : fallback));
    setMessage('');
    dialog.showModal();
    setComposerOpen(true);
  }
  const [locatingSearch, setLocatingSearch] = useState(false);
  const [searchLocationMessage, setSearchLocationMessage] = useState('');
  const [browserOnline, setBrowserOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const [usingCachedFeed, setUsingCachedFeed] = useState(offlineMode);
  const offlineSnapshotRef = useRef(offlineSnapshot);
  const searchLatitude = useRef<HTMLInputElement>(null);
  const searchLongitude = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);
  const feedGeneration = useRef(0);
  const baseUrl = apiBaseUrl;
  const accessToken = session.accessToken;
  const owner = { issuer: session.issuer, subject: session.subject };
  const uncertainSubmissionCount = pending?.filter(record => record.status === 'uncertain').length ?? 0;
  useEffect(() => { offlineSnapshotRef.current = offlineSnapshot; }, [offlineSnapshot]);
  useEffect(() => {
    const update = () => setBrowserOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  useEffect(() => {
    if (!(offlineMode || usingCachedFeed) || !offlineSnapshot) return;
    const sessionExpiresAt = Date.parse(offlineSnapshot.validatedAt) + OFFLINE_ACCESS_WINDOW_MS;
    const alertExpiresAt = offlineSnapshot.alertsCachedAt ? Date.parse(offlineSnapshot.alertsCachedAt) + OFFLINE_ACCESS_WINDOW_MS : Number.POSITIVE_INFINITY;
    const expiresAt = Math.min(sessionExpiresAt, alertExpiresAt);
    const checkExpiry = async () => {
      if (document.visibilityState !== 'visible') return;
      const current = await createOfflineAccessStore().read(owner).catch(() => undefined);
      if (!current) { setAlerts([]); setListState('error'); onOfflineExpired(); }
      else { setAlerts([...current.alerts]); onOfflineSnapshot(current); }
    };
    const timer = window.setTimeout(() => { void checkExpiry(); }, Math.max(0, expiresAt - Date.now()));
    window.addEventListener('focus', checkExpiry);
    document.addEventListener('visibilitychange', checkExpiry);
    return () => { window.clearTimeout(timer); window.removeEventListener('focus', checkExpiry); document.removeEventListener('visibilitychange', checkExpiry); };
  }, [offlineMode, usingCachedFeed, offlineSnapshot, owner.issuer, owner.subject, onOfflineSnapshot, onOfflineExpired]);
  async function refreshPending() {
    try {
      const store = createSubmissionStore();
      const owner = { issuer: session.issuer, subject: session.subject };
      const records = await store.listPending(owner);
      const coordinator = createSubmissionCoordinator(store, createBrowserSubmissionLock());
      await Promise.all(records.filter(record => record.status === 'sending')
        .map(record => coordinator.markInterrupted(owner, record.clientReportId).catch(() => undefined)));
      await Promise.all(records.filter(record => record.status === 'accepted' && record.photoStatus === 'sending')
        .map(record => coordinator.markPhotoInterrupted(owner, record.clientReportId).catch(() => undefined)));
      setPending(await store.listPending(owner));
      setStorageError(false);
    } catch { setPending(null); setStorageError(true); }
  }

  async function confirmPublished(reportId: string) {
    try {
      const removed = await createSubmissionStore().confirmPublished(owner, reportId);
      if (!removed) {
        setMessage('El reporte ya no está en revisión incierta; actualizamos su estado.');
        await refreshPending();
        return;
      }
      setMessage('La copia local se borró. La alerta publicada no se modificó.');
      await refreshPending();
    } catch {
      setMessage('No se pudo borrar la copia local. El reporte y su evidencia siguen conservados.');
    }
  }
  useEffect(() => {
    let active = true;
    Promise.resolve().then(async () => {
      const store = createSubmissionStore();
      const owner = { issuer: session.issuer, subject: session.subject };
      const records = await store.listPending(owner);
      const coordinator = createSubmissionCoordinator(store, createBrowserSubmissionLock());
      await Promise.all(records.filter(record => record.status === 'sending')
        .map(record => coordinator.markInterrupted(owner, record.clientReportId).catch(() => undefined)));
      await Promise.all(records.filter(record => record.status === 'accepted' && record.photoStatus === 'sending')
        .map(record => coordinator.markPhotoInterrupted(owner, record.clientReportId).catch(() => undefined)));
      return store.listPending(owner);
    }).then(records => {
      if (active) setPending(records);
    }).catch(() => { if (active) setStorageError(true); });
    return () => { active = false; };
  }, [session.issuer, session.subject]);
  useEffect(() => {
    let active = true;
    feedGeneration.current++;
    setLoadingMore(false);
    if (offlineMode) {
      setUsingCachedFeed(true);
      setAlerts([...(offlineSnapshotRef.current?.alerts ?? [])]);
      setNextCursor(null);
      setListState('ready');
      return () => { active = false; };
    }
    setUsingCachedFeed(false);
    setListState('loading');
    Promise.resolve().then(() => {
      if (!baseUrl) throw new Error('La API no está configurada.');
      const api = createAlertsApi(baseUrl, transport);
      return nearbyCenter ? api.nearby(accessToken, nearbyCenter, undefined, filters) : api.list(accessToken, undefined, filters);
    }).then(async page => {
      if (!active) return;
      if (!nearbyCenter && !filters.category && !filters.severity) await createOfflineAccessStore().replaceAlerts(owner, page.items).catch(() => {});
      if (active) {
        setAlerts(page.items); setNextCursor(page.nextCursor ?? null); setListState('ready'); setMoreError(false); setUsingCachedFeed(false);
      }
    }).catch(async error => {
      if (!active) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        onOfflineSnapshot(null); onDenied();
        setAlerts([]); setListState('denied');
      } else if (!nearbyCenter && !filters.category && !filters.severity && !(error instanceof ApiError && error.status === 400)) {
        const current = await createOfflineAccessStore().read(owner).catch(() => undefined);
        if (!active) return;
        if (current) {
          onOfflineSnapshot(current);
          setAlerts([...current.alerts]); setNextCursor(null); setListState('ready'); setUsingCachedFeed(true);
        } else { setAlerts([]); setListState('error'); }
      } else { setAlerts([]); setListState('error'); }
    });
    return () => { active = false; };
  }, [accessToken, baseUrl, version, nearbyCenter, filters, profileAlias, offlineMode, browserOnline]);

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (uncertainSubmissionCount > 0) {
      setMessage('Resuelve primero el resultado incierto de tu reporte anterior antes de publicar otra alerta.');
      return;
    }
    if (locating || submitting.current || blocked || pending === null || (browserOnline && !baseUrl)) return;
    if (reportPoint === null) {
      setMessage('Coloca el pin en el mapa antes de publicar.');
      return;
    }
    const form = event.currentTarget;
    const values = new FormData(form);
    const draft: AlertDraft = {
      title: String(values.get('title') ?? ''), description: String(values.get('description') ?? ''),
      category: values.get('category') as AlertDraft['category'], impact: values.get('impact') as AlertDraft['impact'],
      severity: values.get('severity') as AlertDraft['severity'],
      location: reportPoint,
      placeReference: String(values.get('placeReference') ?? ''),
      observedAt: new Date().toISOString(),
    };
    submitting.current = true;
    setSending(true);
    setBlocked(true);
    let photo: Blob | undefined;
    let prepared;
    try {
      const file = values.get('photo');
      if (file instanceof File && file.size > 0) photo = await processPhoto(file);
      prepared = prepareAlert(draft, undefined, photo ? 'pending' : 'none');
    } catch (error) { submitting.current = false; setSending(false); setBlocked(false); setMessage(error instanceof Error ? error.message : 'Revisa los campos del reporte.'); return; }
    setMessage('Guardando el reporte antes de enviarlo…');
    let saved = false;
    try {
      const owner = { issuer: session.issuer, subject: session.subject };
      if (offlineMode || usingCachedFeed || !browserOnline) {
        const access = await createOfflineAccessStore().read(owner).catch(() => undefined);
        if (!access) { onOfflineExpired(); setMessage('La autorización offline venció. Conéctate y valida tu cuenta antes de guardar otro reporte.'); return; }
      }
      const store = createSubmissionStore();
      await store.save(owner, prepared, photo);
      saved = true;
      const reportId = (JSON.parse(prepared.body) as { clientReportId: string }).clientReportId;
      if (offlineMode || usingCachedFeed || !browserOnline) {
        form.reset();
        setReportPoint(null);
        setMessage('Reporte guardado en este dispositivo. Aún no se ha enviado.');
        await refreshPending();
        setBlocked(false);
        composerDialog.current?.close();
        return;
      }
      if (!baseUrl) throw new Error('La API no está configurada.');
      const targetApiUrl = baseUrl;
      const result = await createSubmissionCoordinator(store, createBrowserSubmissionLock()).runClassified(owner, reportId, async snapshot => {
        const current = sessionSource.getSnapshot();
        if (!current || current.issuer !== owner.issuer || current.subject !== owner.subject || current.accessToken !== accessToken) {
          throw new Error('La sesión ha cambiado.');
        }
        try {
          const result = await createAlertsApi(targetApiUrl, transport).create(accessToken, snapshot) as { id: string };
          return { kind: 'accepted' as const, value: result.id, alertId: result.id };
        } catch (error) {
          if (error instanceof ApiError && error.status === 400) return { kind: 'rejected' as const, value: error.code ?? null };
          if (error instanceof ApiError && error.status === 429) return { kind: 'rejected' as const, value: 'rate-limited' };
          throw error;
        }
      });
      if (result.status !== 'completed' || result.value.status === 'not-prepared') throw new Error('No fue posible iniciar el envío.');
      if (result.value.status === 'accepted') {
        const alertId = result.value.value;
        if (!alertId) throw new Error('La alerta se aceptó sin devolver una identidad válida.');
        form.reset();
        setReportPoint(null);
        let photoMessage = '';
        if (photo) {
          try { await uploadStoredPhoto(reportId, alertId); photoMessage = ' La foto también se adjuntó.'; }
          catch {
            const photoState = await store.get(owner, reportId).catch(() => undefined);
            photoMessage = photoState?.photoStatus === 'rejected'
              ? ' El servidor rechazó la foto; se conserva en este dispositivo para revisión.'
              : ' El reporte quedó publicado; la foto permanece guardada para reintentar su carga.';
          }
        }
        setMessage(`Alerta publicada.${photoMessage} Actualizando publicaciones.`);
        feedGeneration.current++;
        setVersion(value => value + 1);
      } else {
        setMessage(result.value.value === 'rate-limited'
          ? 'Alcanzaste el límite de publicaciones por hora. El reporte no se envió; espera antes de intentarlo de nuevo.'
          : result.value.value === 'location_outside_colombia' ? 'El pin está fuera de Colombia. Muévelo a un punto dentro del país para publicar.'
          : 'El servidor rechazó el reporte. Revisa los datos y vuelve a intentarlo.');
      }
      await refreshPending();
      setBlocked(false);
      if (result.value.status === 'accepted') composerDialog.current?.close();
    } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        onOfflineSnapshot(null); onDenied(); setAlerts([]); setListState('denied');
        }
      setMessage(saved ? 'No se pudo confirmar el envío. Conservamos el intento y no lo enviaremos de nuevo automáticamente.' : 'No se pudo guardar el reporte. Conserva el contenido visible y vuelve a intentarlo cuando el almacenamiento esté disponible.');
      await refreshPending();
      setBlocked(false);
    } finally { submitting.current = false; setSending(false); }
  }

  async function sendPrepared(reportId: string) {
    if (!browserOnline || offlineMode || usingCachedFeed || !baseUrl || sending || blocked) return;
    const targetApiUrl = baseUrl;
    setSending(true); setBlocked(true); setMessage('Enviando el reporte guardado…');
    try {
      const store = createSubmissionStore();
      const result = await createSubmissionCoordinator(store, createBrowserSubmissionLock()).runClassified(owner, reportId, async snapshot => {
        const current = sessionSource.getSnapshot();
        if (!current || current.issuer !== owner.issuer || current.subject !== owner.subject || current.accessToken !== accessToken) throw new Error('La sesión ha cambiado.');
        try { const result = await createAlertsApi(targetApiUrl, transport).create(accessToken, snapshot) as { id: string }; return { kind: 'accepted' as const, value: result.id, alertId: result.id }; }
        catch (error) {
          if (error instanceof ApiError && error.status === 400) return { kind: 'rejected' as const, value: null };
          if (error instanceof ApiError && error.status === 429) return { kind: 'rejected' as const, value: 'rate-limited' };
          throw error;
        }
      });
      if (result.status === 'completed' && result.value.status === 'accepted') {
        const alertId = result.value.value;
        if (!alertId) throw new Error('La alerta se aceptó sin devolver una identidad válida.');
        const submission = await store.get(owner, reportId);
        let photoMessage = '';
        if (submission?.photoStatus === 'pending') {
          try { await uploadStoredPhoto(reportId, alertId); photoMessage = ' La foto también se adjuntó.'; }
          catch {
            const photoState = await store.get(owner, reportId).catch(() => undefined);
            photoMessage = photoState?.photoStatus === 'rejected'
              ? ' El servidor rechazó la foto; se conserva en este dispositivo para revisión.'
              : ' La alerta quedó enviada; la foto sigue pendiente y puede reintentarse.';
          }
        }
        setMessage(`Reporte enviado.${photoMessage}`); feedGeneration.current++; setVersion(value => value + 1); returnAfterAction();
      } else if (result.status === 'completed' && result.value.status === 'rejected') setMessage(result.value.value === 'rate-limited'
        ? 'Alcanzaste el límite de publicaciones por hora. El reporte no se envió; espera antes de intentarlo de nuevo.'
        : 'El servidor rechazó el reporte guardado. Puedes revisarlo y corregirlo.');
      else setMessage('El reporte no se envió porque ya no estaba disponible para envío.');
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        onOfflineSnapshot(null); onDenied(); setAlerts([]); setListState('denied');
      }
      setMessage('No se pudo confirmar el envío. El reporte quedó en revisión y no se repetirá automáticamente.');
    } finally { await refreshPending(); setBlocked(false); setSending(false); }
  }

  async function uploadStoredPhoto(reportId: string, alertId: string) {
    if (!baseUrl || !browserOnline || offlineMode || usingCachedFeed) throw new Error('La foto requiere conexión y validación en línea.');
    const store = createSubmissionStore();
    const lock = createBrowserSubmissionLock();
    const result = await lock.run(owner, `photo-${reportId}`, async () => {
      if (!await store.claimPhoto(owner, reportId)) throw new Error('La foto ya se está procesando o no está pendiente.');
      try {
        const photo = await store.getPhoto(owner, reportId);
        if (!photo) throw new Error('No se encontró la foto guardada.');
        const current = sessionSource.getSnapshot();
        if (!current || current.issuer !== owner.issuer || current.subject !== owner.subject || current.accessToken !== accessToken) throw new Error('La sesión cambió antes de cargar la foto.');
        await createAlertsApi(baseUrl, transport).uploadPhoto(accessToken, alertId, photo);
        await store.markPhotoUploaded(owner, reportId);
      } catch (error) {
        const definitive = error instanceof ApiError && error.status >= 400 && error.status < 500 && ![401, 403, 408, 429].includes(error.status);
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          onOfflineSnapshot(null); onDenied(); setAlerts([]); setListState('denied');
        }
        if (definitive) await store.markPhotoRejected(owner, reportId).catch(() => {});
        else await store.markPhotoUncertain(owner, reportId).catch(() => {});
        throw error;
      }
    });
    if (result.status !== 'completed') throw new Error('La foto ya está en proceso en otra pestaña.');
    await refreshPending();
  }

  async function retryPhoto(reportId: string, alertId: string) {
    if (sending || blocked || !browserOnline) return;
    setSending(true); setBlocked(true); setMessage('Cargando la foto pendiente…');
    try { await uploadStoredPhoto(reportId, alertId); setMessage('Foto adjuntada a la alerta.'); }
    catch {
      const photoState = await createSubmissionStore().get(owner, reportId).catch(() => undefined);
      setMessage(photoState?.photoStatus === 'rejected'
        ? 'El servidor rechazó la foto. Se conserva en este dispositivo para revisión y no se reintentará.'
        : 'No se confirmó la carga. Conservamos la foto y no la reintentamos automáticamente.');
    }
    finally { await refreshPending(); setBlocked(false); setSending(false); }
  }

  async function loadMore() {
    if (!nextCursor || loadingMore || !baseUrl) return;
    setLoadingMore(true);
    setMoreError(false);
    const generation = feedGeneration.current;
    try {
      const api = createAlertsApi(baseUrl, transport);
      const page = nearbyCenter ? await api.nearby(accessToken, nearbyCenter, nextCursor, filters) : await api.list(accessToken, nextCursor, filters);
      if (generation !== feedGeneration.current) return;
      if (!nearbyCenter && !filters.category && !filters.severity) await createOfflineAccessStore().appendAlerts(owner, page.items).catch(() => {});
      setAlerts(current => {
        const existing = new Set(current.map(alert => alert.id));
        return [...current, ...page.items.filter(alert => { if (existing.has(alert.id)) return false; existing.add(alert.id); return true; })];
      });
      setNextCursor(page.nextCursor ?? null);
    } catch (error) {
      if (generation !== feedGeneration.current) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        onOfflineSnapshot(null); onDenied(); setAlerts([]); setListState('denied');
      }
      else if (error instanceof ApiError && error.status === 400) { setNextCursor(null); setMoreError(true); }
      else setMoreError(true);
    } finally { if (generation === feedGeneration.current) setLoadingMore(false); }
  }

  async function changeConfirmation(alertId: string, value: 'still_active' | 'no_longer_active' | 'remove') {
    if (!baseUrl) return '';
    try {
      const api = createAlertsApi(baseUrl, transport);
      if (value === 'remove') await api.removeConfirmation(accessToken, alertId);
      else await api.confirm(accessToken, alertId, value);
      const updated = await api.detail(accessToken, alertId);
      setAlerts(current => current.map(alert => alert.id === alertId ? updated : alert));
      return value === 'remove' ? 'Confirmación retirada.' : 'Confirmación guardada.';
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        onOfflineSnapshot(null); onDenied(); setAlerts([]); setListState('denied');
        return '';
      }
      return 'No se pudo actualizar la confirmación. Revisa la conexión e inténtalo de nuevo.';
    }
  }

  function searchNearby(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locatingSearch) return;
    const values = new FormData(event.currentTarget);
    const latitude = Number(values.get('latitude'));
    const longitude = Number(values.get('longitude'));
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) return;
    feedGeneration.current++;
    setNearbyCenter({ latitude, longitude });
  }


  function locateSearch() {
    if (locatingSearch) return;
    const priorLatitude = searchLatitude.current?.value;
    const priorLongitude = searchLongitude.current?.value;
    const fail = () => { setLocatingSearch(false); setSearchLocationMessage('No se obtuvo la ubicación. Puedes introducir las coordenadas manualmente.'); };
    setSearchLocationMessage('');
    if (!navigator.geolocation) { fail(); return; }
    setLocatingSearch(true);
    try { navigator.geolocation.getCurrentPosition(position => {
      setLocatingSearch(false);
      if (searchLatitude.current?.value !== priorLatitude || searchLongitude.current?.value !== priorLongitude) {
        setSearchLocationMessage('Las coordenadas cambiaron mientras se obtenía la ubicación; conservamos tus cambios.'); return;
      }
      const { latitude, longitude } = position.coords;
      if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180 || !searchLatitude.current || !searchLongitude.current) { fail(); return; }
      searchLatitude.current.value = String(latitude);
      searchLongitude.current.value = String(longitude);
      setSearchLocationMessage('Ubicación obtenida. Pulsa buscar para consultar alertas cercanas.');
    }, fail, { timeout: 10000, maximumAge: 0 }); } catch { fail(); }
  }


  if (listState === 'denied') return <section className="entry" role="alert"><h1>Acceso no disponible</h1><p>Tu sesión no permite consultar alertas. Vuelve a iniciar sesión cuando el acceso esté disponible.</p></section>;
  const admin = profileRole === 'admin';
  const navigation: { id: WorkspaceSection; label: string; mobileOverflow?: boolean }[] = [
    ...(admin ? [{ id: 'overview' as const, label: 'Resumen' }] : []),
    { id: 'map', label: 'Mapa' },
    { id: 'alerts', label: 'Alertas' },
    { id: 'mine', label: 'Mis reportes' },
    ...(admin ? [{ id: 'moderation' as const, label: 'Moderación', mobileOverflow: true }] : []),
    { id: 'profile', label: 'Perfil', mobileOverflow: admin },
  ];
  const heading = navigation.find(item => item.id === activeSection)?.label ?? 'Resumen';
  const ownAlerts = alerts.filter(alert => alert.isAuthor);
  const displayedAlerts = alerts;
  const cardMedia = baseUrl && !offlineMode && !usingCachedFeed ? {
    baseUrl, accessToken, transport, onDenied: () => { onOfflineSnapshot(null); onDenied(); setAlerts([]); setListState('denied'); },
  } : undefined;
  const selectedMapAlert = mapAlert && alerts.find(alert => alert.id === mapAlert.id);

  function closeMapAlert() {
    setMapAlert(null);
    if (!mapAlert) return;
    const { id, trigger } = mapAlert;
    requestAnimationFrame(() => {
      const marker = document.querySelector<HTMLElement>(`[data-alert-id="${CSS.escape(id)}"]`);
      (trigger.isConnected ? trigger : marker)?.focus({ preventScroll: true });
    });
  }

  return <div className="product-shell" data-section={activeSection}>
    <nav className="workspace-nav" aria-label="Navegación principal" onKeyDown={event => {
      if (event.key === 'Escape' && mobileMenuOpen) {
        setMobileMenuOpen(false);
        event.currentTarget.querySelector<HTMLButtonElement>('.workspace-nav-more')?.focus();
      }
    }}>
      {navigation.map(item => <button key={item.id} type="button"
        className={`workspace-nav-item${item.mobileOverflow ? ' workspace-nav-overflow' : ''}`}
        aria-current={activeSection === item.id ? 'page' : undefined} onClick={event => {
          if (mobileMenuOpen && item.mobileOverflow) event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('.workspace-nav-more')?.focus();
          navigate(item.id);
        }} data-mobile-open={item.mobileOverflow && mobileMenuOpen ? 'true' : undefined}>
        <NavigationIcon name={item.id} /><span>{item.label}</span>
      </button>)}
      {admin && <button className="workspace-nav-item workspace-nav-more" type="button" aria-expanded={mobileMenuOpen}
        data-active={activeSection === 'profile' || activeSection === 'moderation' ? 'true' : undefined}
        onClick={event => {
          const nav = event.currentTarget.parentElement;
          setMobileMenuOpen(!mobileMenuOpen);
          if (!mobileMenuOpen) requestAnimationFrame(() => nav?.querySelector<HTMLButtonElement>('.workspace-nav-overflow')?.focus());
        }}><NavigationIcon name="more" /><span>Más</span></button>}
    </nav>
    <div className="app-main" id="workspace-content" tabIndex={-1}>
      {activeSection !== 'map' && <div className="page-heading"><div><p className="context">Comunidad de transportistas · Colombia</p><h1>{heading}</h1><p>{activeSection === 'overview' ? 'Actividad comunitaria y herramientas de moderación.' : activeSection === 'alerts' ? 'Revisa publicaciones, evidencia y confirmaciones de la comunidad.' : activeSection === 'mine' ? 'Consulta el estado de tus alertas y borradores guardados.' : activeSection === 'moderation' ? 'Revisa reportes de la comunidad y registra decisiones.' : 'Gestiona tu identidad visible en las publicaciones.'}</p></div></div>}
      {message && !composerOpen && <p className="workspace-feedback" role="status">{message}</p>}
      {activeSection === 'map' && <section className="map-screen" aria-labelledby="map-workspace-title">
        <div className="map-viewport">
          <div className="map-upper-controls">
            <div className="map-screen-toolbar"><div><h1 id="map-workspace-title">Mapa de alertas</h1><p>{displayedAlerts.length} {displayedAlerts.length === 1 ? 'alerta visible' : 'alertas visibles'} · Colombia</p></div><button className="primary map-publish-button" type="button" aria-haspopup="dialog" onClick={() => openComposer()}>＋ Publicar alerta</button></div>
            <div className="map-filter-bar"><label>Tipo<select disabled={offlineMode || usingCachedFeed} value={filters.category ?? ''} onChange={event => { feedGeneration.current++; setFilters(current => ({ ...current, category: event.target.value || undefined })); }}><option value="">Todos los tipos</option><option value="poor_road">Vía en mal estado</option><option value="full_closure">Cierre total</option><option value="partial_closure">Cierre parcial</option><option value="accident">Accidente</option><option value="landslide_flood">Derrumbe o inundación</option><option value="roadworks">Obras</option><option value="freight_restriction">Restricción de carga</option></select></label><label>Severidad<select disabled={offlineMode || usingCachedFeed} value={filters.severity ?? ''} onChange={event => { feedGeneration.current++; setFilters(current => ({ ...current, severity: event.target.value || undefined })); }}><option value="">Todas</option><option value="low">Baja</option><option value="medium">Media</option><option value="high">Alta</option><option value="unknown">Desconocida</option></select></label></div>
            {(offlineMode || usingCachedFeed) && <aside className="offline-notice map-offline-notice" role="status"><strong>Mapa con el último listado guardado</strong><p>La cartografía requiere conexión. Los pines muestran la última información disponible en este dispositivo.</p><button className="secondary" type="button" onClick={onRevalidate}>Revalidar conexión</button></aside>}
          </div>
        <details className="search-tools map-search-tools"><summary>Buscar por cercanía o trayecto</summary>
          {(offlineMode || usingCachedFeed) ? <p className="hint">Las búsquedas por ubicación requieren conexión.</p> : <form onSubmit={searchNearby} className="nearby-form"><p>Buscar alertas activas en un radio de 20 km.</p><button type="button" className="secondary" onClick={locateSearch} disabled={locatingSearch}>{locatingSearch ? 'Obteniendo ubicación…' : 'Usar mi ubicación'}</button>{searchLocationMessage && <p role="status">{searchLocationMessage}</p>}<div className="field-pair"><label>Latitud<input ref={searchLatitude} name="latitude" type="number" min="-90" max="90" step="any" required /></label><label>Longitud<input ref={searchLongitude} name="longitude" type="number" min="-180" max="180" step="any" required /></label></div><button type="submit" className="secondary" disabled={locatingSearch}>Buscar alertas cercanas</button>{nearbyCenter && <button type="button" className="secondary" onClick={() => { feedGeneration.current++; setNearbyCenter(null); }}>Quitar búsqueda</button>}</form>}
          <p className="hint">La consulta por corredor A–B estará disponible cuando se integre el servicio geoespacial.</p>
        </details>
        {listState === 'loading' && <p className="map-state" role="status">Cargando alertas para el mapa…</p>}{listState === 'error' && <p className="map-state" role="alert">No se pudieron cargar alertas. Revisa la conexión o consulta Alertas.</p>}
        <AlertMap alerts={displayedAlerts} ready={listState === 'ready'} onViewCenter={center => { mapCenter.current = center; }}
          onOpenAlert={(id, trigger) => setMapAlert({ id, trigger })} />
        </div>
      </section>}
      {activeSection === 'map' && selectedMapAlert && <AlertDetailsDialog onClose={closeMapAlert}>
        <AlertCard alert={selectedMapAlert} media={cardMedia}>
          {cardMedia && <ConfirmationControls alert={selectedMapAlert} change={changeConfirmation} />}
        </AlertCard>
      </AlertDetailsDialog>}
      {activeSection === 'overview' && profileRole === 'admin' && <section className="overview-screen" aria-label="Resumen de actividad">
        <div className="kpi-strip"><article><span>Alertas en esta consulta</span><strong>{alerts.length}</strong><small>{usingCachedFeed || offlineMode ? 'Último listado guardado' : 'Registros cargados del servicio'}</small></article><article><span>Alertas vigentes</span><strong>{alerts.filter(alert => alert.status === 'active').length}</strong><small>En las páginas cargadas</small></article><article><span>Alertas vencidas o cerradas</span><strong>{alerts.filter(alert => alert.status === 'expired' || alert.status === 'closed').length}</strong><small>En las páginas cargadas</small></article></div>
        <div className="overview-grid"><div className="overview-primary"><section className="overview-main panel"><div className="section-heading"><div><p className="eyebrow">Actividad vial</p><h2>Alertas recientes</h2></div><button type="button" className="secondary" onClick={() => navigate('alerts')}>Ver publicaciones</button></div>{listState === 'loading' && <p role="status">Consultando el servicio…</p>}{listState === 'error' && <p role="alert">No fue posible consultar alertas. Puedes reintentar desde Alertas.</p>}{alerts.length === 0 && listState === 'ready' && <p className="empty">Aún no hay publicaciones en el listado disponible.</p>}<ul className="recent-list">{alerts.slice(0, 4).map(alert => <li key={alert.id}><span className={`severity-mark severity-${alert.severity ?? 'unknown'}`} aria-hidden="true"/><div><strong>{alert.title}</strong><p>{alert.authorAlias} · {new Date(alert.observedAt).toLocaleString('es-CO')}</p></div><span className="status-pill">{alert.status === 'active' ? 'Activa' : alert.status === 'expired' ? 'Vencida' : 'Cerrada'}</span></li>)}</ul></section></div><aside className="overview-rail"><section className="safety-card"><span className="eyebrow">Seguridad vial</span><h2>Primero, detente</h2><p>Consulta o publica alertas únicamente cuando estés estacionado en un lugar seguro.</p></section><section className="quick-card"><span className="eyebrow">Acceso rápido</span><button type="button" className="quick-action" onClick={() => navigate('mine')}>▤ <span><strong>Revisar mis reportes</strong><small>Incluye borradores offline</small></span></button><button type="button" className="quick-action" onClick={() => navigate('map')}>⌖ <span><strong>Abrir mapa</strong><small>Ver la ubicación de alertas</small></span></button></section></aside></div>
      </section>}
      <div className="workspace">
      {activeSection === 'alerts' && <AlertFeedLayout publish={() => void openComposer()} controls={<>
        <h2>Filtrar alertas</h2>
        <div className="field-pair"><label>Filtrar por tipo<select disabled={offlineMode || usingCachedFeed} value={filters.category ?? ''} onChange={event => { feedGeneration.current++; setFilters(current => ({ ...current, category: event.target.value || undefined })); }}><option value="">Todos</option><option value="poor_road">Vía en mal estado</option><option value="full_closure">Cierre total</option><option value="partial_closure">Cierre parcial</option><option value="accident">Accidente</option><option value="landslide_flood">Derrumbe o inundación</option><option value="roadworks">Obras</option><option value="freight_restriction">Restricción de carga</option></select></label><label>Filtrar por severidad<select disabled={offlineMode || usingCachedFeed} value={filters.severity ?? ''} onChange={event => { feedGeneration.current++; setFilters(current => ({ ...current, severity: event.target.value || undefined })); }}><option value="">Todas</option><option value="low">Baja</option><option value="medium">Media</option><option value="high">Alta</option><option value="unknown">Desconocida</option></select></label></div>
        <button type="button" className="cabina-button" onClick={() => setVersion(value => value + 1)} disabled={offlineMode || usingCachedFeed || !browserOnline || listState === 'loading' || loadingMore}>Actualizar</button>
        <div className="feed-query" aria-live="polite"><h3>Resumen de la consulta</h3>
          <p>{listState === 'loading' ? 'Consultando alertas…' : listState === 'error' ? 'Consulta no disponible' : <><strong>{displayedAlerts.length}</strong> {displayedAlerts.length === 1 ? 'alerta cargada' : 'alertas cargadas'}{nextCursor ? ' · Hay más resultados' : ''}{usingCachedFeed ? ' · Consulta guardada' : ''}</>}</p>
          {nearbyCenter && <p>Cercanía · radio de 20 km</p>}
        </div>
      </>}>
        {(offlineMode || usingCachedFeed) && <aside className="offline-notice" role="status"><strong>Consulta offline de solo lectura</strong><p>{offlineSnapshot?.alertsCachedAt ? `Estas alertas se guardaron para tu cuenta el ${new Date(offlineSnapshot.alertsCachedAt).toLocaleString()}.` : 'No había un listado general disponible para guardar.'} La sesión se validó en línea el {offlineSnapshot?.validatedAt ? new Date(offlineSnapshot.validatedAt).toLocaleString() : 'en una fecha anterior'}. La sesión offline vence siete días después de esa validación.</p><p>Sin conexión no se actualizan confirmaciones ni se consultan alertas por cercanía.</p><button className="secondary" type="button" onClick={onRevalidate}>Revalidar conexión</button></aside>}
        {listState === 'loading' && <p role="status">Consultando alertas…</p>}
        {listState === 'error' && <p role="alert">No fue posible consultar las alertas. Revisa tu conexión e intenta actualizar.</p>}
        {listState === 'ready' && displayedAlerts.length === 0 && <p className="empty">{nearbyCenter ? 'No hay alertas activas en esta zona.' : 'Todavía no hay alertas disponibles.'}</p>}
        {listState === 'ready' && displayedAlerts.length > 0 && <ul className="alert-list">{displayedAlerts.map(alert => <li key={alert.id}>
          <AlertCard alert={alert} media={cardMedia}>
            {cardMedia && <>
              <ConfirmationControls alert={alert} change={changeConfirmation} />
              <AlertReport alert={alert} apiBaseUrl={cardMedia.baseUrl} accessToken={accessToken} onDenied={cardMedia.onDenied}
                onComplete={reportMessage => { setMessage(reportMessage); returnAfterAction(); }} />
            </>}
          </AlertCard>
        </li>)}</ul>}
        {listState === 'ready' && nextCursor && <button className="cabina-button feed-more" type="button" onClick={loadMore} disabled={loadingMore}>{loadingMore ? 'Cargando…' : 'Cargar más alertas'}</button>}
        {moreError && <p role="alert">No fue posible cargar más alertas. Actualiza la lista para continuar.</p>}
      </AlertFeedLayout>}
      <dialog
        ref={composerDialog}
        className="composer panel"
        aria-labelledby="compose-title"
        aria-describedby="compose-description"
        onClose={() => { setComposerOpen(false); setLocating(false); }}
        onCancel={event => { if (sending) event.preventDefault(); }}
      >
        <div className="section-heading">
          <h2 id="compose-title">Publicar alerta</h2>
          <button type="button" className="secondary" disabled={sending} onClick={() => composerDialog.current?.close()}>Cerrar</button>
        </div>
        <p id="compose-description">Reporta cuando estés detenido en un lugar seguro. Describe el impacto en la vía y evita incluir datos personales.</p>
        {!baseUrl && <p role="alert">El servicio de alertas aún no está configurado.</p>}
        {storageError && <p role="alert">No se pueden revisar los reportes guardados. La publicación está deshabilitada para evitar duplicados.</p>}
        {pending === null && !storageError && <p role="status">Revisando reportes guardados…</p>}
        {composerOpen && pending && pending.length > 0 && <section aria-labelledby="pending-title"><h3 id="pending-title">Reportes pendientes de revisión</h3><p>Conservamos los reportes y no los enviamos de nuevo automáticamente. Los reportes rechazados se pueden usar como referencia para crear uno corregido.</p>{uncertainSubmissionCount > 0 && <p role="alert">Antes de publicar otra alerta, revisa si este reporte ya aparece. Si confirmas que está publicado, puedes borrar explícitamente su copia local.</p>}<ul>{pending.map(record => <PendingReport key={record.clientReportId} record={record} canSend={record.status === 'prepared' && browserOnline && !offlineMode && !usingCachedFeed} canRetryPhoto={record.status === 'accepted' && !!record.alertId && ['pending', 'uncertain', 'sending'].includes(record.photoStatus) && browserOnline && !offlineMode && !usingCachedFeed} sending={sending} send={() => sendPrepared(record.clientReportId)} retryPhoto={() => { if (record.alertId) void retryPhoto(record.clientReportId, record.alertId); }} confirmPublished={() => void confirmPublished(record.clientReportId)} />)}</ul></section>}
        <form onSubmit={publish}>
          <div className="composer-fields">
          <label>Título<input name="title" autoFocus required minLength={5} maxLength={100} /></label>
          <label>Descripción<textarea name="description" required minLength={10} maxLength={500} rows={3} /></label>
          <label>Tipo de alerta<select name="category" required><option value="poor_road">Vía en mal estado</option><option value="full_closure">Cierre total</option><option value="partial_closure">Cierre parcial</option><option value="accident">Accidente</option><option value="landslide_flood">Derrumbe o inundación</option><option value="roadworks">Obras</option><option value="freight_restriction">Restricción de carga</option></select></label>
          <div className="field-pair"><label>Impacto<select name="impact"><option value="unknown">Desconocido</option><option value="open">Abierta</option><option value="partial">Paso parcial</option><option value="closed">Cerrada</option></select></label><label>Severidad<select name="severity"><option value="unknown">Desconocida</option><option value="low">Baja</option><option value="medium">Media</option><option value="high">Alta</option></select></label></div>
          <label>Foto opcional<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={sending || blocked} /><span className="hint">Se conserva en este dispositivo hasta la carga. Se convierte a JPEG, elimina metadatos y se limita a 5 MiB.</span></label>
          </div>
          <div className="composer-location">
          {composerOpen && <AlertLocationPicker point={reportPoint} onPointChange={setReportPoint}
            onLocatingChange={setLocating} disabled={sending || blocked || pending === null} />}
          <label>Referencia del lugar (opcional)<input name="placeReference" placeholder="Ej. km 42, frente al peaje" maxLength={240} /></label>
          </div>
          <div className="composer-submit">
          <p className="hint report-time-note">La fecha y hora se registran automáticamente al guardar el reporte.</p>
          <button className="primary" type="submit" disabled={locating || sending || blocked || pending === null || uncertainSubmissionCount > 0 || (browserOnline && !baseUrl)}>{sending ? 'Enviando…' : offlineMode || usingCachedFeed || !browserOnline ? 'Guardar para enviar' : 'Publicar alerta'}</button>
          {message && <p role="status" className="feedback">{message}</p>}
          </div>
        </form>
      </dialog>
    </div>
      {activeSection === 'mine' && <section className="mine-screen panel"><div className="section-heading"><div><p className="eyebrow">Tu actividad</p><h2>Alertas propias en el listado cargado</h2></div><span className="count-badge">{ownAlerts.length}</span></div>{ownAlerts.length === 0 ? <p className="empty">No hay alertas propias en las páginas cargadas. El historial completo por cuenta todavía no está disponible.</p> : <ul className="alert-list">{ownAlerts.map(alert => <li key={alert.id}><article><h3>{alert.title}</h3><p>{alert.description}</p><p className="meta">{alert.authorAlias} · {new Date(alert.observedAt).toLocaleString('es-CO')} · {alert.status === 'active' ? 'Activa' : alert.status === 'expired' ? 'Vencida' : 'Cerrada'}</p><div className="confirmation-counts"><span>Vigente: {alert.stillActiveCount ?? 0}</span><span>No vigente: {alert.noLongerActiveCount ?? 0}</span></div></article></li>)}</ul>}<div className="section-heading pending-heading"><div><p className="eyebrow">Almacenamiento local</p><h2>Borradores y envíos pendientes</h2></div><span className="count-badge">{pending?.length ?? '—'}</span></div>{storageError && <p role="alert">No fue posible leer el almacenamiento local.</p>}{pending?.length === 0 && <p className="empty">No tienes borradores locales pendientes.</p>}{pending && pending.length > 0 && <><p className="hint">Los reportes guardados no se envían automáticamente al recuperar conexión. Revisa cada estado antes de reintentar.</p><ul className="pending-list">{pending.map(record => <PendingReport key={record.clientReportId} record={record} canSend={record.status === 'prepared' && browserOnline && !offlineMode && !usingCachedFeed} canRetryPhoto={record.status === 'accepted' && !!record.alertId && ['pending', 'uncertain', 'sending'].includes(record.photoStatus) && browserOnline && !offlineMode && !usingCachedFeed} sending={sending} send={() => sendPrepared(record.clientReportId)} retryPhoto={() => { if (record.alertId) void retryPhoto(record.clientReportId, record.alertId); }} confirmPublished={() => void confirmPublished(record.clientReportId)} />)}</ul></>}</section>}
      {activeSection === 'moderation' && profileRole === 'admin' && <AdminModerationPanel apiBaseUrl={baseUrl} accessToken={accessToken} onDenied={onDenied} />}
      {activeSection === 'profile' && <section className="profile-screen panel"><div className="profile-intro"><span className="avatar avatar-large">{profileAlias.slice(0, 1).toUpperCase()}</span><div><p className="eyebrow">Cuenta TransporMap</p><h2>{profileAlias}</h2><p>{profileRole === 'admin' ? 'Administrador y moderador' : 'Transportista registrado'}</p></div></div><ProfileSettings session={session} profile={profile} apiBaseUrl={apiBaseUrl} onSaved={onProfileSaved} onDenied={onDenied} onComplete={message => { setMessage(message); returnAfterAction(); }} /><div className="profile-facts"><div><span>Sesión</span><strong>Autenticada</strong></div><div><span>Estado de red</span><strong>{browserOnline && !offlineMode ? 'En línea' : 'Consulta offline'}</strong></div><div><span>Datos de demo</span><strong>Sintéticos</strong></div></div><button type="button" className="secondary" onClick={onRevalidate}>Revalidar acceso</button></section>}
    </div>
  </div>;
}

function AlertReport({ alert, apiBaseUrl, accessToken, onDenied, onComplete }: {
  alert: Alert; apiBaseUrl: string; accessToken: string; onDenied: () => void; onComplete: (message: string) => void;
}) {
  const transport = useContext(RequestTransport);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '');
    setBusy(true); setMessage('');
    try {
      const receipt = await createAlertsApi(apiBaseUrl, transport).reportAbuse(accessToken, 'ALERT', alert.id, reason);
      const resultMessage = receipt.created ? 'Reporte recibido para revisión.' : 'Ya habías reportado este contenido.';
      setMessage(resultMessage);
      onComplete(resultMessage);
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) { onDenied(); return; }
      setMessage(error instanceof ApiError && error.status === 429
        ? 'Alcanzaste el límite de reportes. Intenta más tarde.'
        : 'No se pudo enviar el reporte. Revisa la conexión e intenta de nuevo.');
    } finally { setBusy(false); }
  }
  if (alert.isAuthor) return <p className="hint">No puedes reportar tu propia alerta.</p>;
  return <details className="alert-report">
    <summary>Reportar contenido</summary>
    <form onSubmit={submit}>
      <label>Motivo del reporte<textarea name="reason" maxLength={500} minLength={1} required rows={3} /></label>
      <p className="hint">Incluye solo la razón necesaria para revisar esta alerta.</p>
      <button type="submit" className="secondary" disabled={busy}>{busy ? 'Enviando…' : 'Enviar reporte'}</button>
      {message && <p role="status">{message}</p>}
    </form>
  </details>;
}

function AdminModerationPanel({ apiBaseUrl, accessToken, onDenied }: {
  apiBaseUrl?: string; accessToken: string; onDenied: () => void;
}) {
  const transport = useContext(RequestTransport);
  const [reports, setReports] = useState<import('../api/alerts').ModerationReport[] | null>(null);
  const [history, setHistory] = useState<import('../api/alerts').ModerationDecision[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [decisionFeedback, setDecisionFeedback] = useState<{ reportId?: string; text: string; success: boolean } | null>(null);
  const [toastOpen, setToastOpen] = useState(false);
  const [resolvedReports, setResolvedReports] = useState<import('../api/alerts').ModerationReport[]>([]);
  const [targetType, setTargetType] = useState<'ALERT' | 'ACCOUNT'>('ALERT');
  const load = useCallback(async () => {
    if (!apiBaseUrl) { setReports([]); setError('La API de moderación no está configurada.'); return; }
    setLoading(true); setError('');
    try {
      const api = createAlertsApi(apiBaseUrl, transport);
      const [nextReports, nextHistory] = await Promise.all([api.moderationReports(accessToken), api.moderationDecisions(accessToken)]);
      setReports(nextReports);
      setHistory(nextHistory);
    }
    catch (cause) {
      if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) { onDenied(); return; }
      setError('No se pudo cargar la cola de moderación.');
    } finally { setLoading(false); }
  }, [apiBaseUrl, accessToken, onDenied]);
  useEffect(() => { void load(); }, [load]);

  async function applyDecision(input: { targetType: 'ALERT' | 'ACCOUNT'; targetId: string; reportId?: string; action: 'HIDE' | 'RESTORE' | 'SUSPEND' | 'REACTIVATE'; reason: string },
    form: HTMLFormElement, report?: import('../api/alerts').ModerationReport) {
    if (!apiBaseUrl) return;
    setBusy(true); setError(''); setDecisionFeedback(null); setToastOpen(false);
    function feedback(text: string, success: boolean) {
      setDecisionFeedback({ reportId: input.reportId, text, success });
      setToastOpen(true);
    }
    try {
      await createAlertsApi(apiBaseUrl, transport).decideModeration(accessToken, input);
      form.reset();
      if (report) setResolvedReports(current => [...current, report]);
      else setTargetType('ALERT');
      feedback('Acción administrativa registrada.', true);
      await load();
    } catch (cause) {
      if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) { onDenied(); return; }
      feedback(cause instanceof ApiError && cause.status === 409
        ? 'El objetivo ya cambió o no admite esta acción. Actualiza la cola antes de continuar.'
        : 'No se pudo confirmar la decisión. Revisa la cola antes de volver a intentar.', false);
    } finally { setBusy(false); }
  }

  async function decideReport(form: HTMLFormElement, report: import('../api/alerts').ModerationReport,
      action: 'HIDE' | 'SUSPEND', targetTypeForAction: 'ALERT' | 'ACCOUNT', targetId: string) {
    const reason = String(new FormData(form).get('reason') ?? '');
    if (form.reportValidity()) await applyDecision({ targetType: targetTypeForAction, targetId, reportId: report.id, action, reason }, form, report);
  }

  async function decideDirectly(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const action = String(data.get('action')) as 'HIDE' | 'RESTORE' | 'SUSPEND' | 'REACTIVATE';
    await applyDecision({ targetType, targetId: String(data.get('targetId') ?? ''), action,
      reason: String(data.get('reason') ?? '') }, form);
  }

  const queue = [...resolvedReports, ...(reports ?? []).filter(report => !resolvedReports.some(resolved => resolved.id === report.id))];
  const localFeedback = (reportId?: string) => decisionFeedback && decisionFeedback.reportId === reportId
    ? <p className="moderation-feedback" data-success={decisionFeedback.success}>{decisionFeedback.text}</p> : null;

  return <section className="moderation-panel" aria-labelledby="moderation-title">
    <div className="section-heading"><h2 id="moderation-title">Panel de moderación</h2>
      <button type="button" className="secondary" onClick={() => { setResolvedReports([]); setDecisionFeedback(null); setToastOpen(false); void load(); }} disabled={loading || busy}>{loading ? 'Actualizando…' : 'Actualizar cola'}</button></div>
    <div className="admin-metrics"><article><span>Reportes cargados</span><strong>{reports?.length ?? '—'}</strong></article><article><span>Decisiones cargadas</span><strong>{history?.length ?? '—'}</strong></article></div>
    <p>Revisa los reportes con motivo y registra cada decisión. Las acciones se aplican solo después de confirmación del servidor.</p>
    {loading && reports === null && <p role="status">Cargando reportes…</p>}
    {error && <p role="alert">{error}</p>}
    {reports?.length === 0 && <p>No hay reportes pendientes de revisión.</p>}
    {queue.length > 0 && <ul className="moderation-list">{queue.map(report => <li key={report.id}>
      <article><h3>{report.target.type === 'ALERT' ? 'Reporte de alerta' : 'Reporte de cuenta'}</h3>
        <p>{report.reason}</p><p className="meta">{report.createdAt} · ID {report.target.id}</p>
        {resolvedReports.some(resolved => resolved.id === report.id) ? <p>Decisión registrada en el historial.</p> : <form onSubmit={event => { event.preventDefault(); void decideReport(event.currentTarget, report, 'HIDE', 'ALERT', report.target.id); }}>
          <label>Motivo de moderación<textarea name="reason" required maxLength={500} rows={2} /></label>
          <div className="confirmation-actions">
            {report.target.type === 'ALERT' && <button type="submit" className="secondary" disabled={busy}>Ocultar alerta reportada</button>}
            {report.target.type === 'ALERT' && <button type="button" className="secondary" disabled={busy} onClick={event => {
              const form = event.currentTarget.closest('article')?.querySelector('form');
              if (form) void decideReport(form, report, 'SUSPEND', 'ACCOUNT', report.target.ownerId);
            }}>Suspender autor</button>}
            {report.target.type === 'ACCOUNT' && <button type="button" className="secondary" disabled={busy} onClick={event => {
              const form = event.currentTarget.closest('article')?.querySelector('form');
              if (form) void decideReport(form, report, 'SUSPEND', 'ACCOUNT', report.target.id);
            }}>Suspender cuenta reportada</button>}
          </div>
        </form>}
        {localFeedback(report.id)}
      </article>
    </li>)}</ul>}
    <details className="admin-direct-action"><summary>Restaurar alerta o reactivar cuenta</summary>
      <form onSubmit={decideDirectly}>
        <label>Tipo de objetivo<select value={targetType} onChange={event => setTargetType(event.target.value as 'ALERT' | 'ACCOUNT')}><option value="ALERT">Alerta</option><option value="ACCOUNT">Cuenta</option></select></label>
        <label>Identificador del objetivo<input name="targetId" required pattern="[0-9a-fA-F-]{36}" /></label>
        <label>Acción<select name="action" key={targetType}><option value={targetType === 'ALERT' ? 'RESTORE' : 'REACTIVATE'}>{targetType === 'ALERT' ? 'Restaurar visibilidad' : 'Reactivar cuenta'}</option><option value={targetType === 'ALERT' ? 'HIDE' : 'SUSPEND'}>{targetType === 'ALERT' ? 'Ocultar alerta' : 'Suspender cuenta'}</option></select></label>
        <label>Motivo<textarea name="reason" required maxLength={500} rows={2} /></label>
        <button type="submit" className="secondary" disabled={busy}>Registrar acción directa</button>
        {localFeedback()}
      </form>
    </details>
    {toastOpen && decisionFeedback && <div className="moderation-toast" data-success={decisionFeedback.success}>
      <p role={decisionFeedback.success ? 'status' : 'alert'}>{decisionFeedback.text}</p>
      <button type="button" className="secondary" aria-label="Cerrar aviso" onClick={() => setToastOpen(false)}>×</button>
    </div>}
    <details className="moderation-history">
      <summary>Historial de decisiones</summary>
      {history === null && <p role="status">Cargando historial…</p>}
      {history?.length === 0 && <p>Aún no hay decisiones registradas.</p>}
      {history && history.length > 0 && <ul className="moderation-list">{history.map(decision => <li key={decision.id}>
        <article><h3>{decision.action} · {decision.targetType === 'ALERT' ? 'Alerta' : 'Cuenta'}</h3>
          <p>{decision.reason}</p><p className="meta">{decision.createdAt} · objetivo {decision.targetId} · administrador {decision.moderatorId}</p></article>
      </li>)}</ul>}
    </details>
  </section>;
}

function ConfirmationControls({ alert, change }: {
  alert: Alert;
  change: (id: string, value: 'still_active' | 'no_longer_active' | 'remove') => Promise<string>;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const inFlight = useRef(false);
  const confirmation = alert.myConfirmation;
  const valid = typeof alert.isAuthor === 'boolean' && (confirmation === null ||
    (!!confirmation && typeof confirmation === 'object' && (confirmation.value === 'still_active' || confirmation.value === 'no_longer_active') && typeof confirmation.updatedAt === 'string' && confirmation.updatedAt.length > 0));
  if (!valid) return <p>No se pudo consultar tu confirmación.</p>;
  if (alert.isAuthor) return null;
  async function choose(value: 'still_active' | 'no_longer_active' | 'remove') {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage('');
    try { setMessage(await change(alert.id, value)); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return <>
    {(alert.status === 'active' || confirmation) && <div className="confirmation-actions">
    {alert.status === 'active' && <>
      <button type="button" className="secondary" aria-pressed={confirmation?.value === 'still_active'} disabled={busy} onClick={() => void choose('still_active')}>Sigue vigente</button>
      <button type="button" className="secondary" aria-pressed={confirmation?.value === 'no_longer_active'} disabled={busy} onClick={() => void choose('no_longer_active')}>Ya no está vigente</button>
    </>}
    {confirmation && <button type="button" className="secondary" disabled={busy} onClick={() => void choose('remove')}>Retirar mi confirmación</button>}
    </div>}
    <p role="status">{message}</p>
  </>;
}

function PendingReport({ record, canSend, canRetryPhoto, sending, send, retryPhoto, confirmPublished }: { record: StoredSubmission; canSend: boolean; canRetryPhoto: boolean; sending: boolean; send: () => void; retryPhoto: () => void; confirmPublished: () => void }) {
  const [confirmingPublished, setConfirmingPublished] = useState(false);
  const keepCopyButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (confirmingPublished) keepCopyButton.current?.focus(); }, [confirmingPublished]);
  const createdAt = Date.parse(record.createdAt);
  const needsAgeReminder = Number.isFinite(createdAt) && Date.now() - createdAt >= 30 * 24 * 60 * 60 * 1000;
  let body: Record<string, unknown> = {};
  try { body = JSON.parse(record.body) as Record<string, unknown>; } catch { /* preserve unreadable record */ }
  return <li className="pending-report"><strong>{typeof body.title === 'string' ? body.title : 'Reporte guardado'}</strong>
    {needsAgeReminder && <p role="status">Este reporte lleva al menos 30 días en este dispositivo. Revisa si sigue vigente antes de enviarlo; no se ha eliminado.</p>}
    <p>{typeof body.description === 'string' ? body.description : 'No se pudo mostrar la descripción.'}</p>
    <p>Fecha de observación: {typeof body.observedAt === 'string' ? body.observedAt : 'No disponible'}</p>
    <p>Categoría: {typeof body.category === 'string' ? body.category : 'No disponible'}</p>
    <p>Impacto: {typeof body.impact === 'string' ? body.impact : 'No disponible'}; severidad: {typeof body.severity === 'string' ? body.severity : 'No disponible'}</p>
    <p>Ubicación: {body.location && typeof body.location === 'object' && 'latitude' in body.location && 'longitude' in body.location ? `${body.location.latitude}, ${body.location.longitude}` : 'No disponible'}</p>
    <p>Estado: {record.status === 'rejected' ? 'rechazado; puedes revisar sus datos y crear un nuevo reporte corregido' : record.status === 'prepared' ? 'guardado sin enviar' : record.status === 'sending' ? 'envío interrumpido o en curso' : record.status === 'accepted' ? 'alerta enviada' : 'resultado incierto'}</p>
    {record.status === 'uncertain' && <p role="status">El servidor pudo haber guardado este reporte. Comprueba primero el mapa o las publicaciones; no se reenviará automáticamente para evitar duplicados.</p>}
    {record.status === 'uncertain' && !confirmingPublished && <button className="secondary" type="button" onClick={() => setConfirmingPublished(true)}>Ya encontré la alerta publicada</button>}
    {record.status === 'uncertain' && confirmingPublished && <fieldset className="manual-resolution"><legend>Confirmar que ya está publicada</legend><p>Esto borrará solo el reporte y la foto guardados en este dispositivo. No modifica ni retira la alerta del servidor.</p><button ref={keepCopyButton} className="secondary" type="button" onClick={() => setConfirmingPublished(false)}>Conservar copia</button><button className="secondary" type="button" onClick={confirmPublished}>Sí, borrar copia local</button></fieldset>}
    {record.photoStatus !== 'none' && <p>Foto: {record.photoStatus === 'available' ? 'adjuntada' : record.photoStatus === 'pending' ? 'pendiente de envío' : record.photoStatus === 'uncertain' ? 'resultado incierto; requiere reintento manual' : record.photoStatus === 'sending' ? 'carga en curso' : record.photoStatus === 'rejected' ? 'rechazada por el servidor; copia local conservada para revisión' : 'en espera de que se envíe el reporte'}</p>}
    {record.status === 'prepared' && <button className="secondary" type="button" disabled={!canSend || sending} onClick={send}>{sending ? 'Enviando…' : 'Enviar reporte guardado'}</button>}
    {canRetryPhoto && <button className="secondary" type="button" disabled={sending} onClick={retryPhoto}>{sending ? 'Cargando foto…' : 'Reintentar carga de foto'}</button>}
  </li>;
}
