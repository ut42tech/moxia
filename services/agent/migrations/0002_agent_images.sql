-- The user's gallery (spec 0011, ADR 0028): one row per drawing, from the request on. Written
-- only by the UserAgent DO (ADR 0024). `id` is the image id (a UUID the agent makes; the
-- picture's R2 key is images/<id>); `request_id` is the client's. `status` is 'pending',
-- 'done' or 'error'; `reason` (on error) is 'no-conversation' or 'failed'. `prompt` is shown
-- to the owner only. Times are Unix milliseconds; `completed_at` is null while pending.
CREATE TABLE agent_images (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  status TEXT NOT NULL,
  reason TEXT,
  prompt TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  requested_at INTEGER NOT NULL,
  completed_at INTEGER
);
CREATE INDEX agent_images_user_requested ON agent_images (user_id, requested_at DESC);
