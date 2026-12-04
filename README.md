# Redis cache-pressure lab: TTL, SCAN cleanup, and a resumable job

A small, production-shaped lab for a **Performance & Reliability Sprint**.

**The problem:** Redis memory climbs because cache keys were written without a TTL, and a nightly cleanup of expired rows dies halfway. A retry that starts from scratch with `KEYS *` makes the outage worse.

**This lab:** seeds a measurable bad state, shows a broken cleaner that uses `KEYS *` and has no checkpoint, then a fixed cleaner that uses `SCAN`, deletes in budgeted batches, and resumes from a saved cursor. Cache writes in the fixed path set a TTL. Numbers in `benchmarks/sample-report.md` were measured on this demo and are labeled lab-only.

This is an original portfolio demo with a fictional catalog cache (`lab:cache:*` and `browse_events`). It is not a client project and does not use client data or production figures.

## Architecture

```mermaid
flowchart LR
  Seed["POST /seed<br/>keys with no TTL + expired rows"] --> Redis[(Redis)]
  Seed --> PG[(PostgreSQL)]
  Broken["Broken cleaner<br/>KEYS * , no checkpoint, mid-run abort"] --> Redis
  Broken --> PG
  Fixed["Fixed cleaner<br/>SCAN + batches + checkpoint + budget"] --> Redis
  Fixed --> PG
  Fixed --> CP[cleanup_checkpoints]
  Diagnose["GET /diagnose"] --> Redis
  Diagnose --> PG
  Write["POST /write-cache<br/>TTL on write"] --> Redis
```

```mermaid
sequenceDiagram
  participant Op as Operator
  participant API as Lab API
  participant Redis
  participant PG as PostgreSQL

  Op->>API: POST /seed
  API->>Redis: SET lab:cache:N (no TTL)
  API->>PG: insert expired browse_events
  Op->>API: GET /diagnose
  API-->>Op: keysWithoutTtl, used_memory, expired rows
  Op->>API: POST /cleanup strategy=broken
  API->>Redis: KEYS lab:cache:*
  API-->>Op: aborted mid-run, no cursor
  Op->>API: POST /cleanup strategy=fixed
  API->>Redis: SCAN in batches
  API->>PG: save / resume checkpoint
  API-->>Op: status=done or paused
```

## Stack

TypeScript, Fastify, Zod, Pino, ioredis, PostgreSQL, Redis 7, Docker Compose, Vitest, GitHub Actions.

Default `npm test` uses in-memory stores, so it does not need Docker. Compose and `npm run bench` use real Redis and PostgreSQL.

## Quick start

Requires Node.js 22+.

```bash
npm install
npm test
npm run dev
```

Without `REDIS_URL` / `DATABASE_URL`, the API uses in-memory stores.

```bash
curl -s http://127.0.0.1:3000/health
curl -s -X POST http://127.0.0.1:3000/seed \
  -H 'content-type: application/json' \
  -d '{"cacheKeys":1000,"expiredRows":200}'
curl -s http://127.0.0.1:3000/diagnose
```

Interactive docs: [http://127.0.0.1:3000/docs](http://127.0.0.1:3000/docs).

### Docker Compose and the lab benchmark

```bash
docker compose up --build -d --wait
npm run test:compose
REDIS_URL=redis://localhost:6379 DATABASE_URL=postgres://app:app@localhost:5432/cache_pressure npm run bench
```

`npm run bench` writes `benchmarks/sample-report.md`. Those figures are **lab-only**, measured on this compose stack.

Compose credentials are the well-known local values in `.env.example` (`app` / `app`). They are not production secrets.

This lab has **no authentication**. It is a local teaching stack, not something to expose on the public internet.

## How a reliability sprint is run

1. **Baseline.** `GET /diagnose` before changing anything: memory, keys without TTL, expired rows.
2. **Reproduce the failure.** `POST /cleanup` with `strategy=broken` shows a mid-run abort and leftover work with no cursor.
3. **Implement the fix.** TTL on write, `SCAN` + batches, a checkpoint, and a max-runtime budget.
4. **Verify.** Re-run diagnose and compare before/after numbers measured on the same lab seed. Do not invent production savings.
5. **Hand over.** The report, the two cleaners, and the residual limits below.

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Watch mode (memory stores unless env is set) |
| `npm test` | Unit and HTTP tests (in-memory) |
| `npm run test:compose` | Smoke test against a running Compose stack |
| `npm run bench` | Measure before/after on real Redis + Postgres |
| `npm run lint` / `npm run typecheck` | ESLint and `tsc` |
| `npm run scan` | Secretlint |
| `npm run migrate` | Apply SQL migrations (requires `DATABASE_URL`) |

## Trade-offs and limitations

- **Lab-only metrics.** `used_memory` includes Redis allocator overhead. A drop on 20,000 synthetic keys is not a prediction for any production dataset.
- **`KEYS *` is shown on purpose** in the broken cleaner so the contrast is visible. Do not copy that path into a production job.
- **In-memory vs Redis/Postgres.** Tests use memory so they run without Docker. Memory accounting there is payload-size only, not Redis RSS.
- **No auth, no multi-instance lock.** Two overlapping cleaners can race. A real job would take a lease.
- **Helmet CSP is relaxed** so `/docs` can render.
- **Resume is cursor-based**, not perfectly exactly-once: a crash between delete and checkpoint may delete a batch twice (safe) or miss a budget flush (the next run resumes from the last saved cursor).

## License

MIT. This is a portfolio demo; it is not accepting feature requests.
