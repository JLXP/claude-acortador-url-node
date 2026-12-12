/**
 * A client error the global error handler turns into
 * 400 { error: 'Bad Request', message }.
 *
 * It uses the same `status` + `expose` shape as Express/body-parser
 * errors, so error-handler.ts needs no changes to recognise it.
 */
export class BadRequestError extends Error {
  readonly status = 400;
  readonly expose = true;

  constructor(message: string) {
    super(message);
    this.name = 'BadRequestError';
  }
}
