import 'dotenv/config';
import { loadConfig } from './config.js';
import { buildApp } from './app.js';
import { migrate } from './db/migrate.js';
import { createLogger } from './logger.js';
import { createMemoryCache, createMemoryCheckpoints, createMemoryEvents } from './store/memory.js';
import { createPostgresCheckpoints, createPostgresEvents } from './store/postgres.js';
import { createRedisCache } from './store/redis.js';
import type { AppStores } from './types.js';

async function main() {
  const config = loadConfig();
  const logger = createLogger(config.logLevel);

  let stores: AppStores;
  if (config.redisUrl && config.databaseUrl) {
    await migrate(config.databaseUrl);
    stores = {
      cache: createRedisCache(config.redisUrl),
      events: createPostgresEvents(config.databaseUrl),
      checkpoints: createPostgresCheckpoints(config.databaseUrl),
    };
    logger.info('using redis and postgres stores');
  } else {
    stores = {
      cache: createMemoryCache(),
      events: createMemoryEvents(),
      checkpoints: createMemoryCheckpoints(),
    };
    logger.warn('REDIS_URL or DATABASE_URL is not set; using in-memory stores. Data will not persist.');
  }

  const app = await buildApp({ config, stores, logger });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down');
    try {
      await app.close();
      await stores.cache.close();
      await stores.events.close();
      await stores.checkpoints.close();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: config.host, port: config.port });
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
