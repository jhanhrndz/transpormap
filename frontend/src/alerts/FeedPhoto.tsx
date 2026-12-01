import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ApiError, createAlertsApi } from '../api/alerts';

export function FeedPhoto({ title, alertId, baseUrl, accessToken, onDenied, transport }: {
  title: string;
  alertId: string;
  baseUrl: string;
  accessToken: string;
  onDenied: () => void;
  transport?: typeof fetch;
}) {
  const frame = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const [retry, setRetry] = useState(0);
  const [image, setImage] = useState<string>();
  const [failed, setFailed] = useState(false);
  const deny = useEffectEvent(onDenied);
  const getPhoto = useEffectEvent((signal: AbortSignal) =>
    createAlertsApi(baseUrl, transport).getPhoto(accessToken, alertId, signal));

  useEffect(() => {
    const element = frame.current;
    if (!element || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: '200px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    void getPhoto(controller.signal)
      .then(photo => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(photo);
        setImage(objectUrl);
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) deny();
        else setFailed(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [visible, retry, alertId, baseUrl]);

  return <figure ref={frame} className="feed-photo" aria-label="Evidencia fotográfica">
    {image && <img src={image} alt={`Evidencia fotográfica de: ${title}`} />}
    {!image && !failed && <p role="status">Cargando evidencia fotográfica…</p>}
    {!image && failed && <div>
      <p role="alert">No se pudo cargar la evidencia.</p>
      <button className="cabina-button" type="button" onClick={() => { setFailed(false); setRetry(value => value + 1); }}>
        Reintentar carga
      </button>
    </div>}
  </figure>;
}
