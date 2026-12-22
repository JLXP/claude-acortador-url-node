export class NotFoundError extends Error {
  readonly status = 404;
  readonly expose = true;

  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}
