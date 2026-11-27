import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';
import { createMemoryCache, createMemoryCheckpoints, createMemoryEvents } from '../src/store/memory.js';
import { createLogger } from '../src/logger.js';
import type { AppStores } from '../src/types.js';

export type TestContext = {
  app: FastifyInstance;
  stores: AppStores;
  config: Config;
};

export async function startTestApp(overrides?: {
  seedCacheKeys?: number;
  seedExpiredRows?: number;
  cleanBatchSize?: number;
  cleanBudgetMs?: number;
  ttlSeconds?: number;
}): Promise<TestContext> {
  const env: NodeJS.Dict<string> = {
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    SEED_CACHE_KEYS: String(overrides?.seedCacheKeys ?? 40),
    SEED_EXPIRED_ROWS: String(overrides?.seedExpiredRows ?? 30),
    CLEAN_BATCH_SIZE: String(overrides?.cleanBatchSize ?? 10),
    CLEAN_BUDGET_MS: String(overrides?.cleanBudgetMs ?? 60_000),
    PAYLOAD_BYTES: '32',
  };
  if (overrides?.ttlSeconds !== undefined) env.TTL_SECONDS = String(overrides.ttlSeconds);
  const config = loadConfig(env);
  const stores: AppStores = {
    cache: createMemoryCache(),
    events: createMemoryEvents(),
    checkpoints: createMemoryCheckpoints(),
  };
  const app = await buildApp({ config, stores, logger: createLogger('silent') });
  await app.ready();
  return { app, stores, config };
}
