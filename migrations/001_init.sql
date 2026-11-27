CREATE TABLE IF NOT EXISTS browse_events (
  id BIGSERIAL PRIMARY KEY,
  sku TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS browse_events_expires_at_idx ON browse_events (expires_at);

CREATE TABLE IF NOT EXISTS cleanup_checkpoints (
  job TEXT PRIMARY KEY,
  cursor TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
