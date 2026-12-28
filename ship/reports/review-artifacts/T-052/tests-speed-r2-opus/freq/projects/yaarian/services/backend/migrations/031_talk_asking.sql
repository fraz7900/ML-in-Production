-- T-041 S6a0 (design section 7): what asking somebody for a practice call stands on. talk_requests only; no other table is locked.
LOCK TABLE talk_requests IN ACCESS EXCLUSIVE MODE;

-- A held request is stored but never shown to its recipient. The guard of 026 refuses to change it afterwards.
ALTER TABLE talk_requests ADD COLUMN held boolean NOT NULL DEFAULT false;

-- 'withdrawn_closed': an account of the two was closed. Its own word, so that staff do not read a closing as a block.
ALTER TABLE talk_requests DROP CONSTRAINT talk_requests_status_check;
ALTER TABLE talk_requests ADD CONSTRAINT talk_requests_status_check CHECK (status IN (
  'pending','accepted','cancelled','declined','expired','withdrawn_call','withdrawn_block','withdrawn_closed','withdrawn_staff',
  'withdrawn_switch'));

-- Held requests do not count: one would answer the recipient's own request with a conflict and betray itself.
DROP INDEX pending_talk_request_pair;
CREATE UNIQUE INDEX pending_talk_request_pair ON talk_requests (least(requester, recipient), greatest(requester, recipient))
  WHERE status = 'pending' AND NOT held;
-- One open request for each asker, held or not.
CREATE UNIQUE INDEX pending_talk_request_requester ON talk_requests (requester) WHERE status = 'pending';
CREATE INDEX pending_talk_request_recipient ON talk_requests (recipient) WHERE status = 'pending';
-- For the asker's daily limits.
CREATE INDEX talk_requests_by_requester ON talk_requests (requester, created_at);
