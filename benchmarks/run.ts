import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';
import { MidRunAbortError, brokenCacheClean, brokenRowClean } from '../src/cleaners/broken.js';
import { fixedCacheClean, fixedRowClean } from '../src/cleaners/fixed.js';
import { diagnose, type Diagnosis } from '../src/diagnose.js';
import { migrate } from '../src/db/migrate.js';
import { seedCache, seedExpiredRows } from '../src/seed.js';
import { createRedisCache } from '../src/store/redis.js';
import { createPostgresCheckpoints, createPostgresEvents } from '../src/store/postgres.js';

const here = path.dirname(fileURLToPath(import.meta.url));

function mib(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(3)} MiB`;
}

function fmt(diagnosis: Diagnosis): string {
  return [
    `- cache keys: ${diagnosis.cache.keyCount}`,
    `- keys without TTL: ${diagnosis.cache.keysWithoutTtl}`,
    `- Redis used_memory: ${diagnosis.cache.usedMemoryBytes} bytes (${mib(diagnosis.cache.usedMemoryBytes)})`,
    `- expired browse_events rows: ${diagnosis.events.expiredRows}`,
  ].join('\n');
}

async function main() {
  const config = loadConfig();
  if (!config.redisUrl || !config.databaseUrl) {
    console.error('REDIS_URL and DATABASE_URL are required for the lab benchmark');
    process.exit(1);
  }

  await migrate(config.databaseUrl);
  const cache = createRedisCache(config.redisUrl);
  const events = createPostgresEvents(config.databaseUrl);
  const checkpoints = createPostgresCheckpoints(config.databaseUrl);

  try {
    await cache.flushPrefix(config.cachePrefix);
    await events.flush();
    await checkpoints.clear('cache');
    await checkpoints.clear('rows');

    await seedCache(cache, config);
    await seedExpiredRows(events, config);
    const before = await diagnose(cache, events, checkpoints, config.cachePrefix);

    const abortAfterCache = Math.max(1, Math.floor(config.seedCacheKeys * 0.3));
    const abortAfterRows = Math.max(1, Math.floor(config.seedExpiredRows * 0.3));
    const brokenStarted = Date.now();
    let brokenDeleted = 0;
    let brokenAborted = false;
    try {
      await brokenCacheClean(cache, `${config.cachePrefix}*`, abortAfterCache);
    } catch (error) {
      if (error instanceof MidRunAbortError) {
        brokenDeleted = error.deleted;
        brokenAborted = true;
      } else {
        throw error;
      }
    }
    try {
      await brokenRowClean(events, abortAfterRows);
    } catch (error) {
      if (!(error instanceof MidRunAbortError)) throw error;
    }
    const brokenMs = Date.now() - brokenStarted;
    const afterBroken = await diagnose(cache, events, checkpoints, config.cachePrefix);

    const fixedStarted = Date.now();
    let cacheResult = await fixedCacheClean(cache, checkpoints, {
      pattern: `${config.cachePrefix}*`,
      batchSize: config.cleanBatchSize,
      budgetMs: 2,
    });
    while (cacheResult.status === 'paused') {
      cacheResult = await fixedCacheClean(cache, checkpoints, {
        pattern: `${config.cachePrefix}*`,
        batchSize: config.cleanBatchSize,
        budgetMs: config.cleanBudgetMs,
      });
    }
    let rowResult = await fixedRowClean(events, checkpoints, {
      batchSize: config.cleanBatchSize,
      budgetMs: config.cleanBudgetMs,
    });
    while (rowResult.status === 'paused') {
      rowResult = await fixedRowClean(events, checkpoints, {
        batchSize: config.cleanBatchSize,
        budgetMs: config.cleanBudgetMs,
      });
    }
    const fixedMs = Date.now() - fixedStarted;
    const afterFixed = await diagnose(cache, events, checkpoints, config.cachePrefix);

    const measuredAt = new Date().toISOString();
    const report = `# Cache Pressure Lab — sample report

**Lab-only numbers.** These figures were measured on this demo stack (Redis 7 + PostgreSQL 16 via Docker Compose), not on any client system. Do not treat them as production results or capacity claims.

Measured at: ${measuredAt}

Seed: \`${config.seedCacheKeys}\` cache keys (\`${config.payloadBytes}\` byte payload, no TTL) and \`${config.seedExpiredRows}\` expired \`browse_events\` rows.

## Before cleanup

${fmt(before)}

## Broken cleaner (KEYS / full listing, abort after ${abortAfterCache} cache keys / ${abortAfterRows} rows)

- aborted: ${brokenAborted}
- cache keys deleted before abort: ${brokenDeleted}
- wall time: ${brokenMs} ms

${fmt(afterBroken)}

The leftover keys have no checkpoint, so a retry would start \`KEYS *\` again from scratch.

## Fixed cleaner (SCAN, batches, checkpoint, runtime budget)

- cache: ${cacheResult.status}, deleted ${cacheResult.deleted}, cleaner-reported ${cacheResult.elapsedMs} ms
- rows: ${rowResult.status}, deleted ${rowResult.deleted}, cleaner-reported ${rowResult.elapsedMs} ms
- wall time including resume: ${fixedMs} ms

${fmt(afterFixed)}

Memory change versus the pre-cleanup baseline: ${mib(before.cache.usedMemoryBytes - afterFixed.cache.usedMemoryBytes)} released (${before.cache.usedMemoryBytes - afterFixed.cache.usedMemoryBytes} bytes). Redis still holds process overhead, so the used_memory figure will not drop to zero.
`;

    const out = path.join(here, 'sample-report.md');
    await fs.writeFile(out, report, 'utf8');
    console.log(report);
    console.log(`Wrote ${out}`);
  } finally {
    await cache.close();
    await events.close();
    await checkpoints.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
