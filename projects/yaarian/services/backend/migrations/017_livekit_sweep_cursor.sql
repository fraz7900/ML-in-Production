-- Inventory sweep cursor (T-019.1f, join-check design 4.5): the last in-scope room (in name order) a sweep pass finished,
-- so a pass resumes after it and a restart does not start the cycle over. At most one row; absent means start at the top.
-- Numbered 017 because 016 is taken by the open lock-sequence migration (T-029). A cursor is only a scheduling hint: it
-- settles nothing (D-001).
CREATE TABLE livekit_sweep_cursor (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  last_room text NOT NULL
);
