import { Writable } from 'node:stream';
import pino, { type DestinationStream, type Logger, type LoggerOptions } from 'pino';

export const REDACT_CENSOR = '[REDACTED]';

export const redactPaths = [
  'req.headers.authorization',
  'email',
  'token',
  'accessToken',
  'password',
  '*.email',
  '*.token',
  '*.accessToken',
  '*.password',
  '*.authorization',
];

export function loggerOptions(level = 'info'): LoggerOptions {
  return {
    level,
    redact: { paths: redactPaths, censor: REDACT_CENSOR },
  };
}

export function createLogger(level = 'info', destination?: DestinationStream): Logger {
  return pino(loggerOptions(level), destination);
}

export function createCapturingLogger(level = 'debug'): { logger: Logger; output: () => string } {
  const chunks: string[] = [];
  const destination = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk));
      callback();
    },
  });
  const logger = pino({ ...loggerOptions(level) }, destination);
  return { logger, output: () => chunks.join('') };
}
