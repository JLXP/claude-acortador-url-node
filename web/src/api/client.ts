import { getToken } from '../auth/session';

export interface AuthResult {
  user: { id: number; email: string; name: string; createdAt: string };
  token: string;
}

export interface ShortUrl {
  code: string;
  originalUrl: string;
  shortUrl: string;
  createdAt: string;
  /** null when the link never expires. */
  expiresAt: string | null;
}

export interface UrlStats extends ShortUrl {
  totalClicks: number;
  /** Clicks inside the dashboard's window (the last 30 days by default). */
  rangeClicks: number;
  lastClickAt: string | null;
  expired: boolean;
}

/** The parts of GET /dashboard this app uses. */
export interface Dashboard {
  range: { days: number };
  summary: {
    totalUrls: number;
    totalClicks: number;
    rangeClicks: number;
    uniqueVisitors: number;
  };
  urls: UrlStats[];
  pagination: { limit: number; offset: number; total: number };
}

/** The API answered with an error status. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`API responded with status ${status}`);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** No usable answer: server down, or something other than the API replied. */
export class ConnectionError extends Error {
  constructor() {
    super('Could not reach the API');
    this.name = 'ConnectionError';
  }
}

async function request(path: string, init: RequestInit): Promise<unknown> {
  let response: Response;
  let data: unknown;
  try {
    response = await fetch(path, init);
    // The API always answers in JSON; the dev proxy doesn't when the API is down.
    data = await response.json();
  } catch {
    throw new ConnectionError();
  }
  if (!response.ok) throw new ApiError(response.status);
  return data;
}

function post(path: string, body: unknown, headers: Record<string, string> = {}): Promise<unknown> {
  return request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

function bearer(): Record<string, string> {
  return { Authorization: `Bearer ${getToken() ?? ''}` };
}

export async function login(email: string, password: string): Promise<AuthResult> {
  return (await post('/auth/login', { email, password })) as AuthResult;
}

export async function register(name: string, email: string, password: string): Promise<AuthResult> {
  return (await post('/auth/register', { name, email, password })) as AuthResult;
}

export async function getDashboard(limit: number, offset: number): Promise<Dashboard> {
  return (await request(`/dashboard?limit=${limit}&offset=${offset}`, {
    headers: bearer(),
  })) as Dashboard;
}

export interface NewUrl {
  url: string;
  /** Without it, the API generates the code. */
  alias?: string;
  /** ISO-8601 UTC. Without it, the link never expires. */
  expiresAt?: string;
}

export async function createUrl(newUrl: NewUrl): Promise<ShortUrl> {
  return (await post('/urls', newUrl, bearer())) as ShortUrl;
}
