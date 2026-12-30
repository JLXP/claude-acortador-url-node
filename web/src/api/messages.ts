import { ApiError, ConnectionError } from './client';

/** Turns a failed request into something the user can act on. */
export function messageFor(
  err: unknown,
  statusMessages: Readonly<Record<number, string>> = {},
): string {
  if (err instanceof ConnectionError) {
    return 'No se pudo conectar con el servidor. Comprueba que esté en marcha y vuelve a intentarlo.';
  }
  const known = err instanceof ApiError ? statusMessages[err.status] : undefined;
  return known ?? 'Algo falló en el servidor. Vuelve a intentarlo en unos minutos.';
}
