-- What each user's agent produced for them (ADR 0028). Written only by the UserAgent DO
-- (ADR 0024). One row per finished request (`status` 'done' or 'error'): whose agent
-- (`user_id`, an auth user id), which room, what kind of output, the text, the model id, and
-- when it was requested and finished (Unix milliseconds).
CREATE TABLE agent_outputs (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  text TEXT NOT NULL,
  model TEXT NOT NULL,
  requested_at INTEGER NOT NULL,
  completed_at INTEGER NOT NULL
);
CREATE INDEX agent_outputs_user_room_requested ON agent_outputs (user_id, room_id, requested_at);
