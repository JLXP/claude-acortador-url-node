import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiError, getDashboard, type Dashboard } from '../api/client';
import { messageFor } from '../api/messages';
import { clearToken } from '../auth/session';
import { CreateUrlForm } from '../components/CreateUrlForm';
import { UrlTable } from '../components/UrlTable';

const PAGE_SIZE = 20;
const NUMBER = new Intl.NumberFormat('es');

export function DashboardPage() {
  const navigate = useNavigate();
  // A new object, even with the same offset, loads the data again.
  const [query, setQuery] = useState({ offset: 0 });
  const [data, setData] = useState<Dashboard>();
  const [error, setError] = useState<string>();

  const expireSession = useCallback(() => {
    clearToken();
    navigate('/login', { replace: true, state: { expired: true } });
  }, [navigate]);

  function logOut() {
    clearToken();
    navigate('/login', { replace: true });
  }

  useEffect(() => {
    let current = true;
    getDashboard(PAGE_SIZE, query.offset).then(
      (dashboard) => {
        if (!current) return;
        setData(dashboard);
        setError(undefined);
      },
      (err: unknown) => {
        if (!current) return;
        if (err instanceof ApiError && err.status === 401) expireSession();
        else setError(messageFor(err));
      },
    );
    return () => {
      current = false;
    };
  }, [query, expireSession]);

  return (
    <main className="dashboard">
      <header className="top">
        <p className="brand">Snap</p>
        <button type="button" className="button-quiet" onClick={logOut}>
          Cerrar sesión
        </button>
      </header>
      <CreateUrlForm
        onCreated={() => setQuery({ offset: 0 })}
        onSessionExpired={expireSession}
      />
      <section className="links" aria-labelledby="links-title">
        <h1 id="links-title">Tus enlaces</h1>
        {error && (
          <div className="form-error" role="alert">
            <p>{error}</p>
            <button
              type="button"
              className="button-quiet"
              onClick={() => setQuery({ offset: query.offset })}
            >
              Reintentar
            </button>
          </div>
        )}
        {!data && !error && <p role="status">Cargando tus enlaces…</p>}
        {data && <Links data={data} onPage={(offset) => setQuery({ offset })} />}
      </section>
    </main>
  );
}

function Links({ data, onPage }: { data: Dashboard; onPage: (offset: number) => void }) {
  const { summary, range, urls, pagination } = data;
  if (summary.totalUrls === 0) {
    return <p>Aún no tienes enlaces. Pega arriba una dirección larga para crear el primero.</p>;
  }

  const { limit, offset, total } = pagination;
  const stats = [
    ['Enlaces', summary.totalUrls],
    ['Clics en total', summary.totalClicks],
    [`Clics, últimos ${range.days} días`, summary.rangeClicks],
    [`Visitantes únicos, últimos ${range.days} días`, summary.uniqueVisitors],
  ] as const;

  return (
    <>
      <dl className="summary">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{NUMBER.format(value)}</dd>
          </div>
        ))}
      </dl>
      <UrlTable urls={urls} days={range.days} />
      {total > limit && (
        <nav className="pages" aria-label="Páginas de enlaces">
          <button
            type="button"
            className="button-quiet"
            disabled={offset === 0}
            onClick={() => onPage(Math.max(0, offset - limit))}
          >
            Anterior
          </button>
          <span>
            {offset + 1}–{offset + urls.length} de {total}
          </span>
          <button
            type="button"
            className="button-quiet"
            disabled={offset + limit >= total}
            onClick={() => onPage(offset + limit)}
          >
            Siguiente
          </button>
        </nav>
      )}
    </>
  );
}
