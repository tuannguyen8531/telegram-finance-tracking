export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'CONFLICT'
  | 'DUPLICATE_REQUEST'
  | 'NOT_FOUND'
  | 'STORAGE_ERROR'
  | 'UNAUTHORIZED';

export class AppError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'AppError';
    this.code = code;
  }
}
