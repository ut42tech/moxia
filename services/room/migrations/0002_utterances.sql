-- The room log's utterances (spec 0005). Written only by the Room DO (ADR 0024). One row per
-- final utterance: who said it (`user_id`, an auth user id), when it started and ended (the
-- room's clock, Unix milliseconds) and the text. Audio is never stored.
CREATE TABLE utterances (
  id TEXT PRIMARY KEY NOT NULL,
  room_id TEXT NOT NULL REFERENCES rooms (id),
  user_id TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER NOT NULL,
  text TEXT NOT NULL
);
CREATE INDEX utterances_room_started ON utterances (room_id, started_at);
