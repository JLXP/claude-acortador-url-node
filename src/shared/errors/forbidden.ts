export class ForbiddenError extends Error {
  readonly status = 403;
  readonly expose = true;

  constructor(message: string) {
    super(message);
    this.name = 'ForbiddenError';
  }
}
