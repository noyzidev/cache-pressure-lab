import { afterEach, describe, expect, it } from 'vitest';
import { startTestApp, type TestContext } from './helpers.js';

let ctx: TestContext;

afterEach(async () => {
  if (ctx) await ctx.app.close();
});

describe('TTL policy and HTTP API', () => {
  it('sets a TTL on write-cache and reports it in diagnose', async () => {
    ctx = await startTestApp({ ttlSeconds: 120, seedCacheKeys: 5 });
    await ctx.app.inject({
      method: 'POST',
      url: '/seed',
      payload: { cacheKeys: 5, expiredRows: 0 },
    });

    const before = await ctx.app.inject({ method: 'GET', url: '/diagnose' });
    expect(before.statusCode).toBe(200);
    expect(before.json().cache.keysWithoutTtl).toBe(5);

    const written = await ctx.app.inject({
      method: 'POST',
      url: '/write-cache',
      payload: { key: 'fresh', value: 'ok' },
    });
    expect(written.statusCode).toBe(200);
    expect(written.json().ttlSeconds).toBeGreaterThan(0);
    expect(written.json().ttlSeconds).toBeLessThanOrEqual(120);

    const after = await ctx.app.inject({ method: 'GET', url: '/diagnose' });
    expect(after.json().cache.keysWithoutTtl).toBe(5);
    expect(after.json().cache.keyCount).toBe(6);
  });

  it('runs broken then fixed cleanup through the HTTP API', async () => {
    ctx = await startTestApp({ seedCacheKeys: 20, seedExpiredRows: 12 });
    await ctx.app.inject({
      method: 'POST',
      url: '/seed',
      payload: { cacheKeys: 20, expiredRows: 12 },
    });

    const broken = await ctx.app.inject({
      method: 'POST',
      url: '/cleanup',
      payload: { strategy: 'broken', target: 'cache', abortAfter: 6 },
    });
    expect(broken.statusCode).toBe(200);
    expect(broken.json().aborted).toBe(true);
    expect(broken.json().deletedBeforeAbort).toBe(6);

    const mid = await ctx.app.inject({ method: 'GET', url: '/metrics' });
    expect(mid.json().cache.keysWithoutTtl).toBe(14);

    const fixed = await ctx.app.inject({
      method: 'POST',
      url: '/cleanup',
      payload: { strategy: 'fixed', target: 'all', budgetMs: 60_000 },
    });
    expect(fixed.statusCode).toBe(200);
    expect(fixed.json().cache.status).toBe('done');
    expect(fixed.json().rows.status).toBe('done');

    const done = await ctx.app.inject({ method: 'GET', url: '/diagnose' });
    expect(done.json().cache.keysWithoutTtl).toBe(0);
    expect(done.json().events.expiredRows).toBe(0);
  });

  it('serves health and OpenAPI', async () => {
    ctx = await startTestApp();
    const health = await ctx.app.inject({ method: 'GET', url: '/health' });
    expect(health.json()).toEqual({ status: 'ok', cache: 'memory', events: 'memory' });
    const openapi = await ctx.app.inject({ method: 'GET', url: '/openapi.json' });
    expect(openapi.statusCode).toBe(200);
    expect(openapi.json().info.title).toBe('Cache Pressure Lab');
  });
});
