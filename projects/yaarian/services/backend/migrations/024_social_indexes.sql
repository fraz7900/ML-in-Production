-- T-034 S1: indexes on the second column of each social pair.
-- blocks and friend_requests are not partial: discovery and the profile read look at blocks with no other condition, and
-- GET /v1/friend-requests lists every status. friendships is partial: the only lookup by account_b alone (the friend list)
-- reads rows with removed_at IS NULL.
CREATE INDEX blocks_by_target ON blocks (target);
CREATE INDEX friend_requests_by_sender ON friend_requests (sender);
CREATE INDEX friend_requests_by_recipient ON friend_requests (recipient);
CREATE INDEX friendships_by_account_b ON friendships (account_b) WHERE removed_at IS NULL;
