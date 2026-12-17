-- Run as the web application role. The reserved negative test ID never advances the identity.
-- Other sessions cannot see the test question. All writes, including the rate limit, roll back.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';
DO $check$
BEGIN
  INSERT INTO christmas.questions(id, owner_key, request_id, question, ornament)
  OVERRIDING SYSTEM VALUE
  VALUES (-1, repeat('0',64), '00000000-0000-4000-8000-000000000001', 'private migration check', 1);
  UPDATE christmas.questions SET answer='ok', answered_at=now(), revision=revision+1 WHERE id=-1;
  IF NOT EXISTS (SELECT 1 FROM christmas.questions
                 WHERE id=-1 AND answer='ok' AND revision=2 AND removed_at IS NULL) THEN
    RAISE EXCEPTION 'Question check failed';
  END IF;
  INSERT INTO christmas.rate_limits(bucket, minute, hits) VALUES (repeat('0',64), now(), 1)
    ON CONFLICT (bucket, minute) DO UPDATE SET hits=2;
  DELETE FROM christmas.rate_limits WHERE bucket=repeat('0',64) AND minute=now();
END
$check$;
ROLLBACK;
