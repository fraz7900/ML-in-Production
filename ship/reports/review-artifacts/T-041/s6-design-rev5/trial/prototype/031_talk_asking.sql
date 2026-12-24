-- TRIAL ONLY (T-041 S6 design, revision 5, section 7). Not the slice's migration.
LOCK TABLE talk_requests IN ACCESS EXCLUSIVE MODE;
ALTER TABLE talk_requests ADD COLUMN held boolean NOT NULL DEFAULT false;
ALTER TABLE talk_requests DROP CONSTRAINT talk_requests_status_check;
ALTER TABLE talk_requests ADD CONSTRAINT talk_requests_status_check CHECK (status IN ('pending','accepted','cancelled',
  'declined','expired','withdrawn_call','withdrawn_block','withdrawn_closed','withdrawn_staff','withdrawn_switch'));
DROP INDEX pending_talk_request_pair;
CREATE UNIQUE INDEX pending_talk_request_pair ON talk_requests (least(requester, recipient), greatest(requester, recipient))
  WHERE status = 'pending' AND NOT held;
CREATE UNIQUE INDEX pending_talk_request_requester ON talk_requests (requester) WHERE status = 'pending';
CREATE INDEX pending_talk_request_recipient ON talk_requests (recipient) WHERE status = 'pending';
CREATE INDEX talk_requests_by_requester ON talk_requests (requester, created_at);
