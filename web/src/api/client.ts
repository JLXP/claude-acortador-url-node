export interface AuthResult {
  user: { id: number; email: string; name: string; createdAt: string };
  token: string;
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

async function post(path: string, body: unknown): Promise<unknown> {
  let response: Response;
  let data: unknown;
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    // The API always answers in JSON; the dev proxy doesn't when the API is down.
    data = await response.json();
  } catch {
    throw new ConnectionError();
  }
  if (!response.ok) throw new ApiError(response.status);
  return data;
}

export async function login(email: string, password: string): Promise<AuthResult> {
  return (await post('/auth/login', { email, password })) as AuthResult;
}

export async function register(name: string, email: string, password: string): Promise<AuthResult> {
  return (await post('/auth/register', { name, email, password })) as AuthResult;
}
