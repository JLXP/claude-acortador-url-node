import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dashboard, UrlStats } from '../src/api/client';
import { App } from '../src/App';
import { getToken, saveToken } from '../src/auth/session';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  localStorage.clear();
  saveToken('stored-token');
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stats(code: string, overrides: Partial<UrlStats> = {}): UrlStats {
  return {
    code,
    originalUrl: `https://example.com/${code}`,
    shortUrl: `http://localhost:3000/${code}`,
    createdAt: '2026-12-01T10:00:00.000Z',
    totalClicks: 0,
    rangeClicks: 0,
    lastClickAt: null,
    expiresAt: null,
    expired: false,
    ...overrides,
  };
}

function dashboard(urls: UrlStats[], total = urls.length, offset = 0): Dashboard {
  return {
    range: { days: 30 },
    summary: { totalUrls: total, totalClicks: 12, rangeClicks: 7, uniqueVisitors: 5 },
    urls,
    pagination: { limit: 20, offset, total },
  };
}

function next(status: number, body: unknown): void {
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
}

function open(): void {
  render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <App />
    </MemoryRouter>,
  );
}

function create(url: string, alias = ''): void {
  fireEvent.change(screen.getByLabelText('Dirección larga'), { target: { value: url } });
  fireEvent.change(screen.getByLabelText('Alias (opcional)'), { target: { value: alias } });
  fireEvent.click(screen.getByRole('button', { name: 'Acortar enlace' }));
}

describe('links', () => {
  it('shows each link with its stats, using the stored token', async () => {
    next(200, dashboard([
      stats('promo', { totalClicks: 12, rangeClicks: 7, lastClickAt: '2026-12-20T10:00:00.000Z' }),
      stats('unused1'),
    ]));
    open();

    const link = await screen.findByRole('link', { name: '/promo' });
    expect(link.getAttribute('href')).toBe('http://localhost:3000/promo');
    const [, promo, unused] = screen.getAllByRole('row');
    const cells = within(promo!).getAllByRole('cell').map((cell) => cell.textContent);
    expect(cells[0]).toContain('https://example.com/promo');
    expect(cells.slice(1, 3)).toEqual(['12', '7']);
    expect(cells[3]).toContain('2026');
    expect(within(unused!).getByText('Sin clics')).toBeTruthy();

    const [path, init] = fetchMock.mock.calls[0] ?? [];
    expect(path).toBe('/dashboard?limit=20&offset=0');
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer stored-token' });
  });

  it('marks expired links and stops offering them', async () => {
    next(200, dashboard([
      stats('old', { expiresAt: '2026-12-02T10:00:00.000Z', expired: true }),
      stats('active', { expiresAt: '2099-01-01T10:00:00.000Z' }),
    ]));
    open();

    await screen.findByRole('link', { name: '/active' });
    const [, old, active] = screen.getAllByRole('row');
    expect(within(old!).getByText('Expirado')).toBeTruthy();
    expect(within(old!).queryByRole('link')).toBeNull();
    expect(within(old!).queryByRole('button')).toBeNull();
    expect(within(active!).queryByText('Expirado')).toBeNull();
  });

  it('invites to create the first link when there are none', async () => {
    next(200, dashboard([]));
    open();
    expect(await screen.findByText(/Aún no tienes enlaces/)).toBeTruthy();
  });

  it('moves between pages', async () => {
    next(200, dashboard(Array.from({ length: 20 }, (_, i) => stats(`page1-${i}`)), 21));
    next(200, dashboard([stats('last')], 21, 20));
    open();

    fireEvent.click(await screen.findByRole('button', { name: 'Siguiente' }));
    await screen.findByRole('link', { name: '/last' });
    expect(screen.getByText('21–21 de 21')).toBeTruthy();
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/dashboard?limit=20&offset=20');
  });

  it('explains a failure and loads on retry', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('failed'));
    next(200, dashboard([stats('promo')]));
    open();

    expect((await screen.findByRole('alert')).textContent).toMatch(/No se pudo conectar/);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await screen.findByRole('link', { name: '/promo' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('returns to login and drops the token when the API rejects it', async () => {
    next(401, { error: 'Unauthorized' });
    open();
    expect((await screen.findByRole('alert')).textContent).toMatch(/Tu sesión ha caducado/);
    expect(screen.getByRole('heading', { name: 'Inicia sesión' })).toBeTruthy();
    expect(getToken()).toBeNull();
  });
});

describe('logging out', () => {
  it('drops the token, returns to login and keeps the dashboard closed', async () => {
    next(200, dashboard([]));
    open();
    await screen.findByText(/Aún no tienes enlaces/);
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));

    expect(screen.getByRole('heading', { name: 'Inicia sesión' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(getToken()).toBeNull();

    cleanup();
    open();
    expect(screen.getByRole('heading', { name: 'Inicia sesión' })).toBeTruthy();
  });
});

describe('creating a link', () => {
  it('sends the expiration in UTC', async () => {
    next(200, dashboard([]));
    next(201, stats('promo'));
    next(200, dashboard([stats('promo')]));
    open();
    await screen.findByText(/Aún no tienes enlaces/);
    fireEvent.change(screen.getByLabelText('Expira (opcional)'), {
      target: { value: '2099-01-31T18:30' },
    });
    create('https://example.com/long');

    await screen.findByRole('link', { name: '/promo' });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      url: 'https://example.com/long',
      expiresAt: new Date(2099, 0, 31, 18, 30).toISOString(),
    });
  });

  it('rejects an expiration in the past before calling the API', async () => {
    next(200, dashboard([]));
    open();
    await screen.findByText(/Aún no tienes enlaces/);
    fireEvent.change(screen.getByLabelText('Expira (opcional)'), {
      target: { value: '2020-01-01T10:00' },
    });
    create('https://example.com/long');

    expect(screen.getByRole('alert').textContent).toBe('Elige una fecha y hora futuras.');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['with an alias', 'promo', { url: 'https://example.com/long', alias: 'promo' }],
    ['without an alias', '', { url: 'https://example.com/long' }],
  ])('%s: sends it, shows the short link and reloads the list', async (_case, alias, body) => {
    next(200, dashboard([]));
    next(201, stats('promo'));
    next(200, dashboard([stats('promo')]));
    open();
    await screen.findByText(/Aún no tienes enlaces/);
    create('https://example.com/long', alias);

    await screen.findByRole('link', { name: '/promo' });
    expect(screen.getByText('http://localhost:3000/promo')).toBeTruthy();
    const [path, init] = fetchMock.mock.calls[1] ?? [];
    expect(path).toBe('/urls');
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer stored-token' });
    expect(JSON.parse(String(init?.body))).toEqual(body);
    expect(screen.getByLabelText<HTMLInputElement>('Dirección larga').value).toBe('');
  });

  it('explains a taken alias next to the field and keeps the values', async () => {
    next(200, dashboard([]));
    next(409, { error: 'Conflict' });
    open();
    await screen.findByText(/Aún no tienes enlaces/);
    create('https://example.com/long', 'promo');

    expect((await screen.findByRole('alert')).textContent).toMatch(/alias no está disponible/);
    expect(screen.getByLabelText<HTMLInputElement>('Alias (opcional)').value).toBe('promo');
  });

  it('checks the fields before calling the API', async () => {
    next(200, dashboard([]));
    open();
    await screen.findByText(/Aún no tienes enlaces/);
    create('example.com', 'a b');

    expect(screen.getAllByRole('alert').map((el) => el.textContent)).toEqual([
      'Escribe la dirección completa, con http:// o https://.',
      'Usa de 3 a 32 letras sin acentos, números, guiones o guiones bajos.',
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
