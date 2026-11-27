import { randomUUID } from 'node:crypto';
import helmet from '@fastify/helmet';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyBaseLogger, type FastifyError, type FastifyInstance } from 'fastify';
import type { Logger } from 'pino';
import type { Config } from './config.js';
import { HttpError } from './errors.js';
import { createLogger } from './logger.js';
import { registerLabRoutes } from './routes/lab.js';
import type { AppStores } from './types.js';
import './types.js';

export type BuildAppOptions = {
  config: Config;
  stores: AppStores;
  logger?: Logger;
};

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    loggerInstance: (options.logger ?? createLogger(options.config.logLevel)) as FastifyBaseLogger,
    genReqId: (request) => {
      const incoming = request.headers['x-request-id'];
      return typeof incoming === 'string' && incoming.trim() ? incoming.trim() : randomUUID();
    },
    requestIdHeader: 'x-request-id',
  });

  app.decorate('config', options.config);
  app.decorate('stores', options.stores);

  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('x-request-id', request.id);
    return payload;
  });

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Cache Pressure Lab',
        version: '1.0.0',
        description:
          'Demo lab that compares a KEYS-based cleanup that aborts mid-run with a SCAN-based, checkpointed, budgeted cleaner. Lab-only; not a production service.',
      },
    },
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });
  app.get('/openapi.json', { schema: { hide: true } }, async () => app.swagger());

  app.setErrorHandler((error: FastifyError | Error, request, reply) => {
    if (error instanceof HttpError) {
      return reply
        .status(error.statusCode)
        .send({ error: { code: error.code, message: error.message } });
    }
    const fastifyError = error as FastifyError;
    if (fastifyError.validation || fastifyError.code === 'FST_ERR_VALIDATION') {
      return reply.status(400).send({ error: { code: 'bad_request', message: 'Invalid request' } });
    }
    request.log.error({ err: error }, 'unhandled error');
    return reply
      .status(500)
      .send({ error: { code: 'internal_error', message: 'Internal server error' } });
  });

  await registerLabRoutes(app);
  return app;
}
