import type { UrlStats } from '../api/client';
import { CopyButton } from './CopyButton';

const NUMBER = new Intl.NumberFormat('es');
const DATE = new Intl.DateTimeFormat('es', { dateStyle: 'medium' });
const DATE_TIME = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });

export function UrlTable({ urls, days }: { urls: readonly UrlStats[]; days: number }) {
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Tabla de enlaces">
      <table>
        <thead>
          <tr>
            <th scope="col">Enlace</th>
            <th scope="col" className="number">
              Clics
            </th>
            <th scope="col" className="number">
              Últimos {days} días
            </th>
            <th scope="col">Último clic</th>
            <th scope="col">Creado</th>
          </tr>
        </thead>
        <tbody>
          {urls.map((url) => (
            <tr key={url.code}>
              <td className="link-cell">
                <a href={url.shortUrl} target="_blank" rel="noopener">
                  /{url.code}
                </a>
                <CopyButton text={url.shortUrl} />
                <span className="destination" title={url.originalUrl}>
                  {url.originalUrl}
                </span>
              </td>
              <td className="number">{NUMBER.format(url.totalClicks)}</td>
              <td className="number">{NUMBER.format(url.rangeClicks)}</td>
              <td>{url.lastClickAt ? DATE_TIME.format(new Date(url.lastClickAt)) : 'Sin clics'}</td>
              <td>{DATE.format(new Date(url.createdAt))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
