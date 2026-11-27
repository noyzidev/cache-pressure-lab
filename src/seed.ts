import type { Config } from './config.js';
import type { CacheStore, EventStore } from './store/types.js';

export function makePayload(bytes: number): string {
  return 'x'.repeat(bytes);
}

export async function seedCache(cache: CacheStore, config: Config, options?: { withTtl?: boolean }) {
  const payload = makePayload(config.payloadBytes);
  const ttl = options?.withTtl ? config.ttlSeconds : undefined;
  const batchSize = 200;
  for (let i = 0; i < config.seedCacheKeys; i += batchSize) {
    const writes: Promise<void>[] = [];
    const end = Math.min(config.seedCacheKeys, i + batchSize);
    for (let n = i; n < end; n += 1) {
      writes.push(cache.set(`${config.cachePrefix}${n}`, payload, ttl));
    }
    await Promise.all(writes);
  }
  return { keys: config.seedCacheKeys, withTtl: Boolean(ttl) };
}

export async function seedExpiredRows(events: EventStore, config: Config) {
  const payload = makePayload(Math.min(config.payloadBytes, 128));
  const inserted = await events.seedExpired(config.seedExpiredRows, payload);
  return { rows: inserted };
}
