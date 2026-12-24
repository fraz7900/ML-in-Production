-- T-041 S6e2 (design section 7): for counting what one person was shown in the last 24 hours. Held rows are in it too.
CREATE INDEX talk_requests_by_recipient ON talk_requests (recipient, created_at);
