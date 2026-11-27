import type { ZodSchema } from 'zod';

export class HttpError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const errors = {
  badRequest: (message = 'Invalid request') => new HttpError(400, 'bad_request', message),
  conflict: (message = 'Conflict') => new HttpError(409, 'conflict', message),
};

export function parseBody<T>(schema: ZodSchema<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw errors.badRequest(result.error.issues[0]?.message ?? 'Invalid request');
  }
  return result.data;
}
