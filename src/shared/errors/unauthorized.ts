export class UnauthorizedError extends Error {
  readonly status = 401;
  readonly expose = true;

  constructor(message: string) {
    super(message);
    this.name = 'UnauthorizedError';
  }
}
