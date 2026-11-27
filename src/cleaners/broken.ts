import type { CacheStore, EventStore } from '../store/types.js';

export class MidRunAbortError extends Error {
  readonly deleted: number;

  constructor(deleted: number, message = 'simulated mid-run abort') {
    super(message);
    this.name = 'MidRunAbortError';
    this.deleted = deleted;
  }
}

/**
 * Anti-pattern: KEYS * (or a full expired-id listing) and no checkpoint.
 * A crash midway leaves the job unable to resume and the remaining keys in place.
 */
export async function brokenCacheClean(
  cache: CacheStore,
  pattern: string,
  abortAfter: number,
): Promise<{ deleted: number }> {
  const keys = await cache.keys(pattern);
  let deleted = 0;
  for (const key of keys) {
    if (deleted >= abortAfter) {
      throw new MidRunAbortError(deleted);
    }
    await cache.del([key]);
    deleted += 1;
  }
  return { deleted };
}

export async function brokenRowClean(
  events: EventStore,
  abortAfter: number,
): Promise<{ deleted: number }> {
  const ids = await events.listExpiredIds();
  let deleted = 0;
  for (const id of ids) {
    if (deleted >= abortAfter) {
      throw new MidRunAbortError(deleted);
    }
    await events.deleteByIds([id]);
    deleted += 1;
  }
  return { deleted };
}
