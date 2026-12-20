"""PR #106 round 3 (d5cbce0) Opus reproductions. Run: python3 -I pr106-r3-opus-repro.py  (exit 1 = failures shown).

Models the server transition of client-sync.md 11.1 steps 2-3 exactly as written:
  reject (409, no effect) if writeSeq <= high[writer] or base > ownVersion;
  else high[writer] = writeSeq; an ON with any OTHER writer's last_off > base commits high only (409);
  else ownVersion += 1 (also on a no-op), mine = value, OFF records last_off[writer] = ownVersion.
Client side (R7, R10, R14): seq allocated per installation from its journal reservation; base = known at tap;
a 409 conflict retires the tap, marks doubt and verifies with a read; never rebase, never mint a new seq for it.

M1 fact used below: services/backend/src/auth/routes.ts creates the ONLY session of an account at registration
(no login, no refresh), so "writer" = session = account. A second device for the same account exists only when the
same session token is present on two installations (e.g. an iOS keychain item restored from a backup:
sessionStore.ts uses SecureStore defaults, not *_THIS_DEVICE_ONLY), and both use the same writer row.
"""

import sys


class Server:
    def __init__(self):
        self.high, self.last_off, self.version, self.mine = {}, {}, 0, False

    def put(self, writer, seq, base, value):
        if seq <= self.high.get(writer, 0) or base > self.version:
            return 409
        self.high[writer] = seq
        if value and any(w != writer and v > base for w, v in self.last_off.items()):
            return 409
        self.version += 1
        self.mine = value
        if not value:
            self.last_off[writer] = self.version
        return 200


class Install:
    """One app installation. `seq` continues from its own journal reservation (R7, R14)."""

    def __init__(self, server, writer, seq_start, known=0):
        self.server, self.writer, self.seq, self.known = server, writer, seq_start, known

    def tap(self, value):
        self.seq += 1
        status = self.server.put(self.writer, self.seq, self.known, value)
        # R10: 409 -> retire, mark doubt, verify by read (which advances known); no rebase, no resend.
        self.known = max(self.known, self.server.version)
        return status


failures = []

# F-T-028-1981 (a): one session on two installations (restored keychain), journal reservation copied with it.
s = Server()
old = Install(s, "acct-session", seq_start=100)
new = Install(s, "acct-session", seq_start=100)
for _ in range(20):           # user toggles on the old phone for a while; ends ON
    old.tap(True); old.tap(False)
old.tap(True)
assert s.mine is True and s.high["acct-session"] == 141
refused = 0
while new.tap(False) == 409:  # every later turn-off on the new phone is refused until its seq passes 141
    refused += 1
if refused:
    failures.append(f"1981a: {refused} consecutive user turn-offs refused (409, verify shows ON) before one commits")

# F-T-028-1981 (b): journal lost or unreadable while the session key survives (R14 does not cover it).
s = Server()
a = Install(s, "acct-session", seq_start=0)
for _ in range(5):
    a.tap(True); a.tap(False)
a.tap(True)                   # high = 11, server ON
restarted = Install(s, "acct-session", seq_start=0, known=a.known)  # reservation gone, seq restarts
status = restarted.tap(False)
if status == 409 and s.mine:
    failures.append("1981b: after journal loss the user's turn-off is refused and consent stays ON")

# F-T-028-1981 (c): server state regression (point-in-time restore): known > ownVersion refuses every write.
s = Server()
a = Install(s, "acct-session", seq_start=0)
a.tap(True); a.tap(False); a.tap(True)      # version 3, known 3
s.version, s.high = 1, {"acct-session": 1}  # restore to after the first tap: mine ON at version 1
s.mine = True
statuses = [a.tap(False) for _ in range(3)]
if all(x == 409 for x in statuses) and s.mine:
    failures.append(f"1981c: after a restore every turn-off is refused ({statuses}); known never lowers (R5/R7)")

# F-T-028-1982: distinct sessions (future multi-session login): an unobserved OFF retried without expiry
# (R10 'until definitive', R11 detached, R14 journal across restart) reverts an enable that was committed,
# confirmed and announced to the friend (mutual rising edge + consent.mutual push) arbitrarily later.
s = Server()
A = Install(s, "session-A", seq_start=0)
B = Install(s, "session-B", seq_start=0)
seqA, baseA = A.seq + 1, A.known       # A taps OFF at t0; PUT lost before service; A goes offline
A.seq = seqA
assert B.tap(True) == 200 and s.mine   # t0+1 min: B enables; committed, confirmed, friend notified
hours_later = s.put("session-A", seqA, baseA, False)  # t0+48 h: A reconnects, journal restores, exact retry
if hours_later == 200 and not s.mine:
    failures.append("1982: a 48 h old unobserved OFF retry reverts B's committed, confirmed enable (no time bound)")

for line in failures:
    print("FAIL", line)
sys.exit(1 if failures else 0)
