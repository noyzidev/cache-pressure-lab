# Cache Pressure Lab — sample report

**Lab-only numbers.** These figures were measured on this demo stack (Redis 7 + PostgreSQL 16 via Docker Compose), not on any client system. Do not treat them as production results or capacity claims.

Measured at: 2026-11-27T09:53:40.986Z

Seed: `20000` cache keys (`512` byte payload, no TTL) and `5000` expired `browse_events` rows.

## Before cleanup

- cache keys: 20000
- keys without TTL: 20000
- Redis used_memory: 15483920 bytes (14.767 MiB)
- expired browse_events rows: 5000

## Broken cleaner (KEYS / full listing, abort after 6000 cache keys / 1500 rows)

- aborted: true
- cache keys deleted before abort: 6000
- wall time: 3540 ms

- cache keys: 14000
- keys without TTL: 14000
- Redis used_memory: 11291440 bytes (10.768 MiB)
- expired browse_events rows: 3500

The leftover keys have no checkpoint, so a retry would start `KEYS *` again from scratch.

## Fixed cleaner (SCAN, batches, checkpoint, runtime budget)

- cache: done, deleted 14000, cleaner-reported 83 ms
- rows: done, deleted 3500, cleaner-reported 52 ms
- wall time including resume: 141 ms

- cache keys: 0
- keys without TTL: 0
- Redis used_memory: 1241232 bytes (1.184 MiB)
- expired browse_events rows: 0

Memory change versus the pre-cleanup baseline: 13.583 MiB released (14242688 bytes). Redis still holds process overhead, so the used_memory figure will not drop to zero.
