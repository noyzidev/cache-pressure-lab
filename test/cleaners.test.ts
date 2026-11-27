import { afterEach, describe, expect, it } from 'vitest';
import { MidRunAbortError, brokenCacheClean, brokenRowClean } from '../src/cleaners/broken.js';
import { fixedCacheClean, fixedRowClean } from '../src/cleaners/fixed.js';
import { startTestApp, type TestContext } from './helpers.js';

let ctx: TestContext;

afterEach(async () => {
  if (ctx) await ctx.app.close();
});

describe('broken vs fixed cleaners', () => {
  it('aborts a KEYS-based cache clean mid-run and cannot resume from a cursor', async () => {
    ctx = await startTestApp({ seedCacheKeys: 40 });
    await ctx.app.inject({ method: 'POST', url: '/seed', payload: { cacheKeys: 40, expiredRows: 0 } });

    await expect(
      brokenCacheClean(ctx.stores.cache, `${ctx.config.cachePrefix}*`, 10),
    ).rejects.toBeInstanceOf(MidRunAbortError);

    const remaining = await ctx.stores.cache.countWithoutTtl(ctx.config.cachePrefix);
    expect(remaining).toBe(30);
    expect(await ctx.stores.checkpoints.get('cache')).toBeUndefined();
  });

  it('resumes a SCAN-based cache clean from a saved checkpoint', async () => {
    ctx = await startTestApp({ seedCacheKeys: 50, cleanBatchSize: 8, cleanBudgetMs: 1 });
    await ctx.app.inject({
      method: 'POST',
      url: '/seed',
      payload: { cacheKeys: 50, expiredRows: 0 },
    });

    const first = await fixedCacheClean(ctx.stores.cache, ctx.stores.checkpoints, {
      pattern: `${ctx.config.cachePrefix}*`,
      batchSize: 8,
      budgetMs: 0,
    });
    expect(first.status).toBe('paused');
    expect(first.deleted).toBeGreaterThanOrEqual(0);
    const checkpoint = await ctx.stores.checkpoints.get('cache');
    expect(checkpoint).toBeTruthy();

    const second = await fixedCacheClean(ctx.stores.cache, ctx.stores.checkpoints, {
      pattern: `${ctx.config.cachePrefix}*`,
      batchSize: 8,
      budgetMs: 60_000,
    });
    expect(second.status).toBe('done');
    expect(second.deleted).toBe(50);
    expect(await ctx.stores.cache.countWithoutTtl(ctx.config.cachePrefix)).toBe(0);
    expect(await ctx.stores.checkpoints.get('cache')).toBeUndefined();
  });

  it('aborts an expired-row clean mid-run and resumes the budgeted cleaner', async () => {
    ctx = await startTestApp({ seedExpiredRows: 25, cleanBatchSize: 5 });
    await ctx.app.inject({
      method: 'POST',
      url: '/seed',
      payload: { cacheKeys: 0, expiredRows: 25 },
    });

    await expect(brokenRowClean(ctx.stores.events, 7)).rejects.toBeInstanceOf(MidRunAbortError);
    expect(await ctx.stores.events.countExpired()).toBe(18);

    const first = await fixedRowClean(ctx.stores.events, ctx.stores.checkpoints, {
      batchSize: 5,
      budgetMs: 0,
    });
    expect(first.status).toBe('paused');

    const second = await fixedRowClean(ctx.stores.events, ctx.stores.checkpoints, {
      batchSize: 5,
      budgetMs: 60_000,
    });
    expect(second.status).toBe('done');
    expect(await ctx.stores.events.countExpired()).toBe(0);
  });
});
