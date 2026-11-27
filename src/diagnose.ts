import type { CacheStore, CheckpointStore, EventStore } from './store/types.js';
import { CACHE_JOB, ROW_JOB } from './cleaners/fixed.js';

export type Diagnosis = {
  cache: {
    kind: CacheStore['kind'];
    keyCount: number;
    keysWithoutTtl: number;
    usedMemoryBytes: number;
    usedMemoryMiB: number;
  };
  events: {
    kind: EventStore['kind'];
    totalRows: number;
    expiredRows: number;
  };
  checkpoints: {
    cache?: { cursor: string; deleted: number };
    rows?: { cursor: string; deleted: number };
  };
};

export async function diagnose(
  cache: CacheStore,
  events: EventStore,
  checkpoints: CheckpointStore,
  cachePrefix: string,
): Promise<Diagnosis> {
  const memory = await cache.memory();
  const keysWithoutTtl = await cache.countWithoutTtl(cachePrefix);
  const cacheCheckpoint = await checkpoints.get(CACHE_JOB);
  const rowCheckpoint = await checkpoints.get(ROW_JOB);

  return {
    cache: {
      kind: cache.kind,
      keyCount: memory.keyCount,
      keysWithoutTtl,
      usedMemoryBytes: memory.usedMemoryBytes,
      usedMemoryMiB: Number((memory.usedMemoryBytes / (1024 * 1024)).toFixed(3)),
    },
    events: {
      kind: events.kind,
      totalRows: await events.countAll(),
      expiredRows: await events.countExpired(),
    },
    checkpoints: {
      cache: cacheCheckpoint
        ? { cursor: cacheCheckpoint.cursor, deleted: cacheCheckpoint.deleted }
        : undefined,
      rows: rowCheckpoint
        ? { cursor: rowCheckpoint.cursor, deleted: rowCheckpoint.deleted }
        : undefined,
    },
  };
}
