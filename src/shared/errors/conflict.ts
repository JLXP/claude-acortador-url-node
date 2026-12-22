export class ConflictError extends Error {
  readonly status = 409;
  readonly expose = true;

  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}
