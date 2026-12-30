export class GoneError extends Error {
  readonly status = 410;
  readonly expose = true;

  constructor(message: string) {
    super(message);
    this.name = 'GoneError';
  }
}
