import type { CacheStore, CheckpointStore, EventStore } from '../store/types.js';

export type CleanResult = {
  status: 'done' | 'paused';
  deleted: number;
  cursor: string;
  elapsedMs: number;
};

const CACHE_JOB = 'cache';
const ROW_JOB = 'rows';

/**
 * Production-shaped path: SCAN in batches, persist a cursor, honor a runtime budget.
 */
export async function fixedCacheClean(
  cache: CacheStore,
  checkpoints: CheckpointStore,
  options: { pattern: string; batchSize: number; budgetMs: number },
): Promise<CleanResult> {
  const started = Date.now();
  const existing = await checkpoints.get(CACHE_JOB);
  let cursor = existing?.cursor ?? '0';
  let deleted = existing?.deleted ?? 0;

  let first = true;
  do {
    const page = await cache.scan(cursor, options.pattern, options.batchSize);
    if (page.keys.length > 0) {
      deleted += await cache.del(page.keys);
    }
    cursor = page.cursor;
    if (!first && cursor !== '0' && Date.now() - started >= options.budgetMs) {
      await checkpoints.save(CACHE_JOB, cursor, deleted);
      return { status: 'paused', deleted, cursor, elapsedMs: Date.now() - started };
    }
    first = false;
  } while (cursor !== '0');

  await checkpoints.clear(CACHE_JOB);
  return { status: 'done', deleted, cursor: '0', elapsedMs: Date.now() - started };
}

export async function fixedRowClean(
  events: EventStore,
  checkpoints: CheckpointStore,
  options: { batchSize: number; budgetMs: number },
): Promise<CleanResult> {
  const started = Date.now();
  const existing = await checkpoints.get(ROW_JOB);
  const cursor = existing?.cursor ?? '0';
  let deleted = existing?.deleted ?? 0;
  let afterId = Number.parseInt(cursor, 10) || 0;

  let first = true;
  for (;;) {
    const batch = await events.deleteExpiredBatch(options.batchSize, afterId);
    if (batch.deleted === 0) break;
    deleted += batch.deleted;
    afterId = batch.lastId;
    if (!first && Date.now() - started >= options.budgetMs) {
      await checkpoints.save(ROW_JOB, String(afterId), deleted);
      return { status: 'paused', deleted, cursor: String(afterId), elapsedMs: Date.now() - started };
    }
    first = false;
  }

  await checkpoints.clear(ROW_JOB);
  return { status: 'done', deleted, cursor: '0', elapsedMs: Date.now() - started };
}

export { CACHE_JOB, ROW_JOB };
