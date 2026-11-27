import { Redis } from 'ioredis';
import type { CacheStore, MemoryInfo, ScanResult } from './types.js';

export function createRedisCache(redisUrl: string): CacheStore {
  const redis = new Redis(redisUrl, { maxRetriesPerRequest: 3, lazyConnect: false });

  return {
    kind: 'redis',
    async keys(pattern) {
      // Intentionally available so the broken cleaner can demonstrate KEYS *.
      return redis.keys(pattern);
    },
    async scan(cursor, pattern, count): Promise<ScanResult> {
      const [next, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', count);
      return { cursor: next, keys };
    },
    async get(key) {
      return redis.get(key);
    },
    async set(key, value, ttlSeconds) {
      if (ttlSeconds !== undefined) {
        await redis.set(key, value, 'EX', ttlSeconds);
        return;
      }
      await redis.set(key, value);
    },
    async ttl(key) {
      return redis.ttl(key);
    },
    async del(keys) {
      if (keys.length === 0) return 0;
      return redis.del(...keys);
    },
    async flushPrefix(prefix) {
      let cursor = '0';
      do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 500);
        cursor = next;
        if (keys.length > 0) await redis.del(...keys);
      } while (cursor !== '0');
    },
    async memory(): Promise<MemoryInfo> {
      const info = await redis.info('memory');
      const used = /used_memory:(\d+)/.exec(info);
      const dbsize = await redis.dbsize();
      return {
        usedMemoryBytes: used ? Number(used[1]) : 0,
        keyCount: dbsize,
      };
    },
    async countWithoutTtl(prefix) {
      let cursor = '0';
      let count = 0;
      do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 500);
        cursor = next;
        if (keys.length === 0) continue;
        const pipeline = redis.pipeline();
        for (const key of keys) pipeline.ttl(key);
        const results = await pipeline.exec();
        for (const result of results ?? []) {
          const value = result[1];
          if (value === -1) count += 1;
        }
      } while (cursor !== '0');
      return count;
    },
    async close() {
      redis.disconnect();
    },
  };
}
