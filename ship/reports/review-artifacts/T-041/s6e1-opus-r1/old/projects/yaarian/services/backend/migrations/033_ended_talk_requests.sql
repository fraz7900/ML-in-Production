-- T-041 S6e1 (F-T-041-2128): for the deletion of old requests, which else reads every request and call every second. A file
-- of its own, so that its lock on talk_requests is never held together with the lock of 032 on accounts.
CREATE INDEX ended_talk_requests ON talk_requests (closed_at) WHERE status NOT IN ('pending', 'accepted');
