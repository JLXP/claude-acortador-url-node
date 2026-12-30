import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { getToken } from '../src/auth/session';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(path: string): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

function fill(label: string, value: string): void {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function reply(status: number, body: unknown): void {
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status }));
}

/** The auth endpoint answers, and the dashboard that follows stays loading. */
function replyThenDashboard(status: number, body: unknown): void {
  fetchMock
    .mockResolvedValueOnce(new Response(JSON.stringify(body), { status }))
    .mockReturnValue(new Promise(() => {}));
}

function submitLogin(): void {
  fill('Email', 'ana@example.com');
  fill('Contraseña', 'secure-password');
  fireEvent.click(screen.getByRole('button', { name: 'Iniciar sesión' }));
}

function submitRegister(): void {
  fill('Nombre', 'Ana');
  fill('Email', 'ana@example.com');
  fill('Contraseña', 'secure-password');
  fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
}

function sentRequest(): { path: unknown; body: unknown } {
  const [path, init] = fetchMock.mock.calls[0] ?? [];
  return { path, body: JSON.parse(String(init?.body)) };
}

describe('login', () => {
  it('stores the token and goes to the dashboard', async () => {
    replyThenDashboard(200, { user: {}, token: 'login-token' });
    open('/login');
    submitLogin();

    await screen.findByRole('heading', { name: 'Tus enlaces' });
    expect(getToken()).toBe('login-token');
    expect(sentRequest()).toEqual({
      path: '/auth/login',
      body: { email: 'ana@example.com', password: 'secure-password' },
    });
  });

  it('explains wrong credentials, keeps the values and allows a retry', async () => {
    reply(401, { error: 'Unauthorized', message: 'Invalid email or password' });
    open('/login');
    submitLogin();

    expect((await screen.findByRole('alert')).textContent).toBe('Email o contraseña incorrectos.');
    expect(getToken()).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>('Email').value).toBe('ana@example.com');
    expect(screen.getByRole<HTMLButtonElement>('button').disabled).toBe(false);
  });

  it.each([
    ['the network fails', () => fetchMock.mockRejectedValue(new TypeError('failed'))],
    ['the reply is not JSON', () => fetchMock.mockResolvedValue(new Response('', { status: 500 }))],
  ])('reports a connection problem when %s', async (_case, arrange) => {
    arrange();
    open('/login');
    submitLogin();
    expect((await screen.findByRole('alert')).textContent).toMatch(/No se pudo conectar/);
  });

  it('reports a server failure', async () => {
    reply(500, { error: 'Internal Server Error' });
    open('/login');
    submitLogin();
    expect((await screen.findByRole('alert')).textContent).toMatch(/Algo falló en el servidor/);
  });
});

describe('register', () => {
  it('stores the token and goes to the dashboard', async () => {
    replyThenDashboard(201, { user: {}, token: 'register-token' });
    open('/register');
    submitRegister();

    await screen.findByRole('heading', { name: 'Tus enlaces' });
    expect(getToken()).toBe('register-token');
    expect(sentRequest()).toEqual({
      path: '/auth/register',
      body: { name: 'Ana', email: 'ana@example.com', password: 'secure-password' },
    });
  });

  it('explains that the email is taken', async () => {
    reply(409, { error: 'Conflict', message: 'Email is already registered' });
    open('/register');
    submitRegister();
    expect((await screen.findByRole('alert')).textContent).toMatch(/ya está registrado/);
    expect(getToken()).toBeNull();
  });

  it('shows one message per invalid field without calling the API', () => {
    open('/register');
    fill('Email', 'ana');
    fill('Contraseña', 'corta');
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    expect(screen.getAllByRole('alert').map((el) => el.textContent)).toEqual([
      'Escribe tu nombre.',
      'Escribe un email válido, por ejemplo ana@correo.com.',
      'Usa al menos 8 caracteres.',
    ]);
    expect(document.activeElement).toBe(screen.getByLabelText('Nombre'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('clears a field error as soon as that field is edited', () => {
    open('/register');
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    fill('Nombre', 'Ana');

    expect(screen.queryByText('Escribe tu nombre.')).toBeNull();
    expect(screen.getAllByRole('alert')).toHaveLength(2);
  });
});

it('redirects the dashboard to login when there is no token', () => {
  open('/dashboard');
  expect(screen.getByRole('heading', { name: 'Inicia sesión' })).toBeTruthy();
});
