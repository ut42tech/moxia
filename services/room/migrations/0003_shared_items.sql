-- Pictures shared into rooms (spec 0011, ADR 0028): the room log's record of each share, by
-- reference to the picture file images/<image_id>. Written only by the Room DO (ADR 0024).
-- Kept for good. `id` is the panel's item id; `shared_by` and `deleted_by` are auth user ids.
-- Times are Unix milliseconds.
CREATE TABLE shared_items (
  id TEXT PRIMARY KEY NOT NULL,
  room_id TEXT NOT NULL REFERENCES rooms (id),
  kind TEXT NOT NULL,
  image_id TEXT NOT NULL,
  shared_by TEXT NOT NULL,
  shared_at INTEGER NOT NULL,
  deleted_by TEXT,
  deleted_at INTEGER
);
CREATE INDEX shared_items_room ON shared_items (room_id, shared_at);
CREATE INDEX shared_items_image ON shared_items (image_id);
