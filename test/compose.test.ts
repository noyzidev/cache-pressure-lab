import { describe, expect, it } from 'vitest';

const baseUrl = process.env.API_BASE_URL ?? 'http://localhost:3000';
const enabled = process.env.COMPOSE_TEST === '1';

async function request(path: string, init?: RequestInit) {
  const response = await fetch(`${baseUrl}${path}`, init);
  const text = await response.text();
  let body: unknown = text;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status: response.status, body };
}

describe.skipIf(!enabled)('compose smoke test', () => {
  it('seeds a bad cache, shows the broken cleaner abort, then finishes with the fixed cleaner', async () => {
    const health = await request('/health');
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({ status: 'ok', cache: 'redis', events: 'postgres' });

    const seed = await request('/seed', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cacheKeys: 400, expiredRows: 120 }),
    });
    expect(seed.status).toBe(200);

    const before = await request('/diagnose');
    expect((before.body as { cache: { keysWithoutTtl: number } }).cache.keysWithoutTtl).toBe(400);

    const broken = await request('/cleanup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ strategy: 'broken', target: 'cache', abortAfter: 80 }),
    });
    expect(broken.status).toBe(200);
    expect((broken.body as { aborted: boolean }).aborted).toBe(true);

    const mid = await request('/diagnose');
    expect((mid.body as { cache: { keysWithoutTtl: number } }).cache.keysWithoutTtl).toBe(320);

    const fixed = await request('/cleanup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ strategy: 'fixed', target: 'all', budgetMs: 60_000 }),
    });
    expect(fixed.status).toBe(200);

    const after = await request('/diagnose');
    const diagnosis = after.body as {
      cache: { keysWithoutTtl: number };
      events: { expiredRows: number };
    };
    expect(diagnosis.cache.keysWithoutTtl).toBe(0);
    expect(diagnosis.events.expiredRows).toBe(0);

    const written = await request('/write-cache', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: 'compose', value: 'ttl-policy' }),
    });
    expect(written.status).toBe(200);
    expect((written.body as { ttlSeconds: number }).ttlSeconds).toBeGreaterThan(0);
  });
});
