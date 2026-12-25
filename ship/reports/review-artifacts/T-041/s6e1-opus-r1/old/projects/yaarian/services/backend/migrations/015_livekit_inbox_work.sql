-- Inbox work kinds and retry state (T-019.1d, join-check design sections 2 and 4.2). A pending row is either a
-- check still to be decided ('check') or a committed removal item for (room SID, identity, participant SID) that
-- still has to be carried out ('remove'). Numbered 015 because 013 (PR #91) and 014 (PR #98) are taken.
ALTER TABLE livekit_inbox
  ADD COLUMN work text NOT NULL DEFAULT 'check' CHECK (work IN ('check', 'remove')),
  ADD COLUMN retry_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ADD COLUMN alerted boolean NOT NULL DEFAULT false;
CREATE INDEX livekit_inbox_retry ON livekit_inbox (retry_at) WHERE state = 'pending';
