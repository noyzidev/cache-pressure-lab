import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { MidRunAbortError, brokenCacheClean, brokenRowClean } from '../cleaners/broken.js';
import { fixedCacheClean, fixedRowClean } from '../cleaners/fixed.js';
import { diagnose } from '../diagnose.js';
import { parseBody } from '../errors.js';
import { seedCache, seedExpiredRows } from '../seed.js';

const seedSchema = z.object({
  cacheKeys: z.number().int().nonnegative().optional(),
  expiredRows: z.number().int().nonnegative().optional(),
  withTtl: z.boolean().optional(),
});

const cleanupSchema = z.object({
  strategy: z.enum(['broken', 'fixed']),
  target: z.enum(['cache', 'rows', 'all']).default('all'),
  abortAfter: z.number().int().positive().optional(),
  budgetMs: z.number().int().positive().optional(),
});

const writeSchema = z.object({
  key: z.string().min(1).max(200),
  value: z.string().min(1).max(10_000),
});

export async function registerLabRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/health',
    {
      schema: {
        tags: ['ops'],
        summary: 'Liveness probe',
      },
    },
    async () => ({
      status: 'ok' as const,
      cache: app.stores.cache.kind,
      events: app.stores.events.kind,
    }),
  );

  app.get(
    '/diagnose',
    { schema: { tags: ['lab'], summary: 'Measure cache memory, TTL gaps, and leftover checkpoints' } },
    async () => diagnose(app.stores.cache, app.stores.events, app.stores.checkpoints, app.config.cachePrefix),
  );

  app.get(
    '/metrics',
    { schema: { tags: ['lab'], summary: 'Alias of /diagnose' } },
    async () => diagnose(app.stores.cache, app.stores.events, app.stores.checkpoints, app.config.cachePrefix),
  );

  app.post(
    '/seed',
    { schema: { tags: ['lab'], summary: 'Reset and seed a bad (no-TTL) or healthy cache plus expired rows' } },
    async (request) => {
      const body = parseBody(seedSchema, request.body ?? {});
      const config = {
        ...app.config,
        seedCacheKeys: body.cacheKeys ?? app.config.seedCacheKeys,
        seedExpiredRows: body.expiredRows ?? app.config.seedExpiredRows,
      };
      await app.stores.cache.flushPrefix(app.config.cachePrefix);
      await app.stores.events.flush();
      await app.stores.checkpoints.clear('cache');
      await app.stores.checkpoints.clear('rows');
      const cache = await seedCache(app.stores.cache, config, { withTtl: body.withTtl });
      const rows = await seedExpiredRows(app.stores.events, config);
      request.log.info({ cache, rows }, 'lab seeded');
      return { cache, rows };
    },
  );

  app.post(
    '/write-cache',
    { schema: { tags: ['lab'], summary: 'Write one cache entry with the v1 TTL policy' } },
    async (request) => {
      const body = parseBody(writeSchema, request.body);
      const key = body.key.startsWith(app.config.cachePrefix)
        ? body.key
        : `${app.config.cachePrefix}${body.key}`;
      await app.stores.cache.set(key, body.value, app.config.ttlSeconds);
      const ttl = await app.stores.cache.ttl(key);
      return { key, ttlSeconds: ttl };
    },
  );

  app.post(
    '/cleanup',
    { schema: { tags: ['lab'], summary: 'Run the broken or fixed cleanup strategy' } },
    async (request) => {
      const body = parseBody(cleanupSchema, request.body ?? {});
      const abortAfter = body.abortAfter ?? Math.max(1, Math.floor(app.config.seedCacheKeys * 0.3));
      const budgetMs = body.budgetMs ?? app.config.cleanBudgetMs;
      if (body.strategy === 'broken') {
        return runBroken(app, body.target, abortAfter);
      }
      return runFixed(app, body.target, budgetMs);
    },
  );
}

async function runBroken(
  app: FastifyInstance,
  target: 'cache' | 'rows' | 'all',
  abortAfter: number,
) {
  const result: Record<string, unknown> = { strategy: 'broken', aborted: false };
  try {
    if (target === 'cache' || target === 'all') {
      const cache = await brokenCacheClean(app.stores.cache, `${app.config.cachePrefix}*`, abortAfter);
      result.cache = cache;
    }
    if (target === 'rows' || target === 'all') {
      const rows = await brokenRowClean(app.stores.events, abortAfter);
      result.rows = rows;
    }
  } catch (error) {
    if (error instanceof MidRunAbortError) {
      return {
        ...result,
        aborted: true,
        deletedBeforeAbort: error.deleted,
        message: error.message,
      };
    }
    throw error;
  }
  return result;
}

async function runFixed(
  app: FastifyInstance,
  target: 'cache' | 'rows' | 'all',
  budgetMs: number,
) {
  const result: Record<string, unknown> = { strategy: 'fixed' };
  if (target === 'cache' || target === 'all') {
    result.cache = await fixedCacheClean(app.stores.cache, app.stores.checkpoints, {
      pattern: `${app.config.cachePrefix}*`,
      batchSize: app.config.cleanBatchSize,
      budgetMs,
    });
  }
  if (target === 'rows' || target === 'all') {
    result.rows = await fixedRowClean(app.stores.events, app.stores.checkpoints, {
      batchSize: app.config.cleanBatchSize,
      budgetMs,
    });
  }
  return result;
}
