-- Apply once on the existing Undery database as a migration role, before publishing.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';
CREATE SCHEMA IF NOT EXISTS christmas;
CREATE TABLE IF NOT EXISTS christmas.questions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_key char(64) NOT NULL,
  request_id uuid NOT NULL,
  author text NOT NULL DEFAULT '' CHECK (char_length(author) <= 12),
  question text NOT NULL CHECK (char_length(question) BETWEEN 1 AND 200),
  ornament smallint NOT NULL CHECK (ornament BETWEEN 0 AND 8),
  answer text CHECK (char_length(answer) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  answered_at timestamptz,
  removed_at timestamptz,
  revision integer NOT NULL DEFAULT 1,
  CHECK ((answer IS NULL) = (answered_at IS NULL)),
  UNIQUE (owner_key, request_id)
);
CREATE INDEX IF NOT EXISTS christmas_visible ON christmas.questions(id) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS christmas_owner ON christmas.questions(owner_key, id) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS christmas_queue ON christmas.questions(id) WHERE removed_at IS NULL AND answer IS NULL;
CREATE TABLE IF NOT EXISTS christmas.rate_limits (
  bucket char(64) NOT NULL,
  minute timestamptz NOT NULL,
  hits integer NOT NULL,
  PRIMARY KEY (bucket, minute)
);
CREATE INDEX IF NOT EXISTS christmas_rate_expiry ON christmas.rate_limits(minute);
-- Check the complete column contract before committing, without inserting sample messages.
SELECT id, owner_key, request_id, author, question, ornament, answer, created_at,
       answered_at, removed_at, revision FROM christmas.questions LIMIT 0;
SELECT bucket, minute, hits FROM christmas.rate_limits LIMIT 0;
COMMIT;
