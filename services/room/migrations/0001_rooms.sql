-- Rooms (spec 0002). Written only by the Room DO (ADR 0024). `title` is null until named;
-- clients then show the creation time. Times are Unix milliseconds.
CREATE TABLE rooms (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_active_at INTEGER NOT NULL
);
CREATE INDEX rooms_last_active_at ON rooms (last_active_at DESC);
