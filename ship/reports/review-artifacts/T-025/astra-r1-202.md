# F-T-025-202 — Serial moderation cleanup misses the stated removal bound

Design test sketch at b3064cb, not executed.

Run B2 with B connected to four separate accepted calls, all peers publishing continuous tones. Hold sweep, retries and room_started. After admission delay each successful RemoveParticipant, DeleteRoom and ListRooms response by 600 ms, below rooms/media.ts:16 timeout. Keep the two removals per room parallel as in rooms/media.ts:97-106. Suspend B through the listener and timestamp the commit. Three preceding closes take at least 3 × 3 × 600 ms = 5.4 s. No removal request for the fourth room has started at commit + 5 s. Assert last non-silent frame in each direction for every room by commit + 5 s and finish attribution. Repeat for ban.
