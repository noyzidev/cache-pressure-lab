import type {
  CacheStore,
  Checkpoint,
  CheckpointStore,
  EventStore,
  MemoryInfo,
  ScanResult,
} from './types.js';

type Entry = { value: string; expiresAt?: number };

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

export function createMemoryCache(): CacheStore {
  const data = new Map<string, Entry>();

  function isLive(entry: Entry, now = Date.now()): boolean {
    return entry.expiresAt === undefined || entry.expiresAt > now;
  }

  function purgeExpired(): void {
    const now = Date.now();
    for (const [key, entry] of data) {
      if (!isLive(entry, now)) data.delete(key);
    }
  }

  return {
    kind: 'memory',
    async keys(pattern) {
      purgeExpired();
      const re = globToRegExp(pattern);
      return [...data.keys()].filter((key) => re.test(key));
    },
    async scan(cursor, pattern, count) {
      // Key-name cursor so deletes between pages do not skip remaining keys.
      purgeExpired();
      const re = globToRegExp(pattern);
      const all = [...data.keys()].filter((key) => re.test(key)).sort();
      const start = cursor === '0' ? 0 : all.findIndex((key) => key > cursor);
      const from = start < 0 ? all.length : start;
      const keys = all.slice(from, from + count);
      const last = keys[keys.length - 1];
      const exhausted = keys.length === 0 || from + keys.length >= all.length;
      return { cursor: exhausted || !last ? '0' : last, keys };
    },
    async get(key) {
      const entry = data.get(key);
      if (!entry || !isLive(entry)) {
        if (entry) data.delete(key);
        return null;
      }
      return entry.value;
    },
    async set(key, value, ttlSeconds) {
      const expiresAt =
        ttlSeconds !== undefined ? Date.now() + ttlSeconds * 1000 : undefined;
      data.set(key, { value, expiresAt });
    },
    async ttl(key) {
      const entry = data.get(key);
      if (!entry) return -2;
      if (entry.expiresAt === undefined) return -1;
      const remaining = Math.ceil((entry.expiresAt - Date.now()) / 1000);
      if (remaining <= 0) {
        data.delete(key);
        return -2;
      }
      return remaining;
    },
    async del(keys) {
      let deleted = 0;
      for (const key of keys) {
        if (data.delete(key)) deleted += 1;
      }
      return deleted;
    },
    async flushPrefix(prefix) {
      for (const key of [...data.keys()]) {
        if (key.startsWith(prefix)) data.delete(key);
      }
    },
    async memory(): Promise<MemoryInfo> {
      purgeExpired();
      let usedMemoryBytes = 0;
      for (const [key, entry] of data) {
        usedMemoryBytes += Buffer.byteLength(key) + Buffer.byteLength(entry.value);
      }
      return { usedMemoryBytes, keyCount: data.size };
    },
    async countWithoutTtl(prefix) {
      purgeExpired();
      let count = 0;
      for (const [key, entry] of data) {
        if (key.startsWith(prefix) && entry.expiresAt === undefined) count += 1;
      }
      return count;
    },
    async close() {
      // no-op
    },
  };
}

export function createMemoryEvents(): EventStore {
  let nextId = 1;
  const rows = new Map<number, { sku: string; payload: string; expiresAt: Date }>();

  return {
    kind: 'memory',
    async seedExpired(count, payload) {
      const expiredAt = new Date(Date.now() - 60_000);
      for (let i = 0; i < count; i += 1) {
        const id = nextId;
        nextId += 1;
        rows.set(id, { sku: `sku-${id}`, payload, expiresAt: expiredAt });
      }
      return count;
    },
    async countExpired() {
      const now = new Date();
      return [...rows.values()].filter((row) => row.expiresAt <= now).length;
    },
    async countAll() {
      return rows.size;
    },
    async deleteExpiredBatch(batchSize, afterId) {
      const now = new Date();
      const ids = [...rows.entries()]
        .filter(([id, row]) => id > afterId && row.expiresAt <= now)
        .map(([id]) => id)
        .sort((a, b) => a - b)
        .slice(0, batchSize);
      for (const id of ids) rows.delete(id);
      return { deleted: ids.length, lastId: ids[ids.length - 1] ?? afterId };
    },
    async listExpiredIds() {
      const now = new Date();
      return [...rows.entries()]
        .filter(([, row]) => row.expiresAt <= now)
        .map(([id]) => id)
        .sort((a, b) => a - b);
    },
    async deleteByIds(ids) {
      let deleted = 0;
      for (const id of ids) {
        if (rows.delete(id)) deleted += 1;
      }
      return deleted;
    },
    async flush() {
      rows.clear();
    },
    async close() {
      // no-op
    },
  };
}

export function createMemoryCheckpoints(): CheckpointStore {
  const data = new Map<string, Checkpoint>();
  return {
    async get(job) {
      return data.get(job);
    },
    async save(job, cursor, deleted) {
      const checkpoint: Checkpoint = { job, cursor, deleted, updatedAt: new Date() };
      data.set(job, checkpoint);
      return checkpoint;
    },
    async clear(job) {
      data.delete(job);
    },
    async close() {
      // no-op
    },
  };
}

export function matchPattern(key: string, pattern: string): boolean {
  return globToRegExp(pattern).test(key);
}

export function emptyScan(): ScanResult {
  return { cursor: '0', keys: [] };
}
