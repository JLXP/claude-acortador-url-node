import type { ErrorRequestHandler } from 'express';

export interface ErrorHandlerOptions {
  /** When true, the error message is included in the response body. */
  exposeErrors: boolean;
  log?: (err: unknown) => void;
}

interface HttpLikeError {
  status?: unknown;
  statusCode?: unknown;
  expose?: unknown;
  message?: unknown;
}

/**
 * Client errors raised by Express/body-parser (e.g. malformed JSON → 400)
 * carry a 4xx `status` and `expose: true`. Keep those status codes;
 * everything else becomes a 500.
 */
function clientErrorStatus(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const e = err as HttpLikeError;
  const status = typeof e.status === 'number' ? e.status : e.statusCode;
  if (typeof status === 'number' && status >= 400 && status < 500 && e.expose === true) {
    return status;
  }
  return undefined;
}

export function errorHandler({
  exposeErrors,
  log = (err) => console.error(err),
}: ErrorHandlerOptions): ErrorRequestHandler {
  return (err, _req, res, next) => {
    // Response already started: let Express close the connection.
    if (res.headersSent) {
      next(err);
      return;
    }

    const clientStatus = clientErrorStatus(err);
    if (clientStatus !== undefined) {
      const message = (err as HttpLikeError).message;
      const error =
        clientStatus === 401
          ? 'Unauthorized'
          : clientStatus === 403
            ? 'Forbidden'
            : clientStatus === 404
              ? 'Not Found'
              : clientStatus === 409
                ? 'Conflict'
                : 'Bad Request';
      res.status(clientStatus).json({
        error,
        message: typeof message === 'string' ? message : 'Invalid request',
      });
      return;
    }

    log(err);

    const body: { error: string; message?: string } = { error: 'Internal Server Error' };
    if (exposeErrors) {
      body.message = err instanceof Error ? err.message : String(err);
    }
    res.status(500).json(body);
  };
}
