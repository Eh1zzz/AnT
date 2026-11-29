/** Error that is safe to show to the client (message + HTTP status). */
export class AppError extends Error {
  constructor(public message: string, public statusCode = 500) {
    super(message);
    this.name = 'AppError';
  }
}
