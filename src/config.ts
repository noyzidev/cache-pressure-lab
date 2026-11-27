import { z } from 'zod';

const schema = z.object({
  nodeEnv: z.enum(['development', 'test', 'production']).default('development'),
  host: z.string().default('127.0.0.1'),
  port: z.coerce.number().int().positive().default(3000),
  redisUrl: z.string().min(1).optional(),
  databaseUrl: z.string().min(1).optional(),
  logLevel: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  cachePrefix: z.string().min(1).default('lab:cache:'),
  checkpointPrefix: z.string().min(1).default('lab:checkpoint:'),
  ttlSeconds: z.coerce.number().int().positive().default(3600),
  seedCacheKeys: z.coerce.number().int().nonnegative().default(20_000),
  seedExpiredRows: z.coerce.number().int().nonnegative().default(5_000),
  payloadBytes: z.coerce.number().int().positive().default(512),
  cleanBatchSize: z.coerce.number().int().positive().default(200),
  cleanBudgetMs: z.coerce.number().int().positive().default(8_000),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.Dict<string> = process.env): Config {
  return schema.parse({
    nodeEnv: env.NODE_ENV ?? 'development',
    host: env.HOST,
    port: env.PORT,
    redisUrl: env.REDIS_URL || undefined,
    databaseUrl: env.DATABASE_URL || undefined,
    logLevel: env.LOG_LEVEL,
    cachePrefix: env.CACHE_PREFIX,
    checkpointPrefix: env.CHECKPOINT_PREFIX,
    ttlSeconds: env.TTL_SECONDS,
    seedCacheKeys: env.SEED_CACHE_KEYS,
    seedExpiredRows: env.SEED_EXPIRED_ROWS,
    payloadBytes: env.PAYLOAD_BYTES,
    cleanBatchSize: env.CLEAN_BATCH_SIZE,
    cleanBudgetMs: env.CLEAN_BUDGET_MS,
  });
}
