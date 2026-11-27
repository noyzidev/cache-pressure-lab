import pg from 'pg';
import type { Checkpoint, CheckpointStore, EventStore } from './types.js';

const { Pool } = pg;

export function createPostgresEvents(databaseUrl: string): EventStore {
  const pool = new Pool({ connectionString: databaseUrl });

  return {
    kind: 'postgres',
    async seedExpired(count, payload) {
      if (count === 0) return 0;
      // Insert in chunks to keep the query size bounded.
      const chunkSize = 500;
      let inserted = 0;
      while (inserted < count) {
        const n = Math.min(chunkSize, count - inserted);
        const values: unknown[] = [];
        const placeholders: string[] = [];
        for (let i = 0; i < n; i += 1) {
          const base = i * 2;
          placeholders.push(`($${base + 1}, $${base + 2}, now() - interval '1 hour')`);
          values.push(`sku-${inserted + i + 1}`, payload);
        }
        await pool.query(
          `INSERT INTO browse_events (sku, payload, expires_at) VALUES ${placeholders.join(',')}`,
          values,
        );
        inserted += n;
      }
      return inserted;
    },
    async countExpired() {
      const result = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM browse_events WHERE expires_at <= now()`,
      );
      return Number(result.rows[0]?.count ?? 0);
    },
    async countAll() {
      const result = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM browse_events`,
      );
      return Number(result.rows[0]?.count ?? 0);
    },
    async deleteExpiredBatch(batchSize, afterId) {
      const result = await pool.query<{ id: string }>(
        `DELETE FROM browse_events
          WHERE id IN (
            SELECT id FROM browse_events
             WHERE expires_at <= now() AND id > $1
             ORDER BY id
             LIMIT $2
          )
          RETURNING id`,
        [afterId, batchSize],
      );
      const ids = result.rows.map((row) => Number(row.id));
      return {
        deleted: ids.length,
        lastId: ids[ids.length - 1] ?? afterId,
      };
    },
    async listExpiredIds() {
      const result = await pool.query<{ id: string }>(
        `SELECT id FROM browse_events WHERE expires_at <= now() ORDER BY id`,
      );
      return result.rows.map((row) => Number(row.id));
    },
    async deleteByIds(ids) {
      if (ids.length === 0) return 0;
      const result = await pool.query(
        `DELETE FROM browse_events WHERE id = ANY($1::bigint[])`,
        [ids],
      );
      return result.rowCount ?? 0;
    },
    async flush() {
      await pool.query('TRUNCATE browse_events RESTART IDENTITY');
    },
    async close() {
      await pool.end();
    },
  };
}

export function createPostgresCheckpoints(databaseUrl: string): CheckpointStore {
  const pool = new Pool({ connectionString: databaseUrl });

  return {
    async get(job) {
      const result = await pool.query<Checkpoint>(
        `SELECT job, cursor, deleted, updated_at AS "updatedAt"
           FROM cleanup_checkpoints WHERE job = $1`,
        [job],
      );
      return result.rows[0];
    },
    async save(job, cursor, deleted) {
      const result = await pool.query<Checkpoint>(
        `INSERT INTO cleanup_checkpoints (job, cursor, deleted, updated_at)
         VALUES ($1, $2, $3, now())
         ON CONFLICT (job) DO UPDATE
           SET cursor = excluded.cursor,
               deleted = excluded.deleted,
               updated_at = now()
         RETURNING job, cursor, deleted, updated_at AS "updatedAt"`,
        [job, cursor, deleted],
      );
      const row = result.rows[0];
      if (!row) throw new Error('checkpoint upsert returned no row');
      return row;
    },
    async clear(job) {
      await pool.query('DELETE FROM cleanup_checkpoints WHERE job = $1', [job]);
    },
    async close() {
      await pool.end();
    },
  };
}
