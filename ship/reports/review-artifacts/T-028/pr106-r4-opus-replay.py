"""PR #106 round 4 (1f06999) Opus delta replay. Run from anywhere: python3 -I pr106-r4-opus-replay.py

Specification-level replay of client-sync.md section 11 at 1f06999 (W1-W5, R7, R10, R14). No database or network.
Every assertion pins the outcome the page specifies; exit 0 means every pinned outcome held. Lines starting with
"CLOSED" replay round-3 orderings; lines starting with "FINDING" are the new or residual orderings of round 4.
"""

# --- W3 server transition (single era unless W4 is modelled) -------------------------------------------------------


class Server:
    def __init__(self, mine=False, era=1):
        self.era, self.mine, self.version = era, mine, 0
        self.high, self.last_off, self.decided = {}, {}, set()

    def put(self, writer, op, seq, base, era, value):
        # W3 step 1: era, then decided op, then sequence. OFF never compares base.
        if era != self.era:
            return 409, "era"
        if op in self.decided:
            return 409, "duplicate"
        if seq <= self.high.get(writer, 0):
            return 409, "sequence"
        self.high[writer] = seq
        # W3 step 2: ON with base > ownVersion or another writer's last_off > base -> unseen; commit high + op.
        if value and (base > self.version or any(w != writer and v > base for w, v in self.last_off.items())):
            self.decided.add(op)
            return 409, "unseen"
        # W3 step 3.
        self.decided.add(op)
        self.version += 1
        self.mine = value
        if not value:
            self.last_off[writer] = self.version
        return 200, "ok"

    def restore(self, snapshot, new_era):
        """W4: restore with the barrier: new era, everything reset OFF, fences cleared."""
        self.__dict__.update(snapshot)
        self.era, self.mine, self.version = new_era, False, 0
        self.high, self.last_off, self.decided = {}, {}, set()

    def snapshot(self):
        return {k: (v.copy() if hasattr(v, "copy") else v) for k, v in self.__dict__.items()}


class Install:
    """R7/R10/R14 client: frozen base, remint on 'sequence' only for the latest tap of an intact journal."""

    _ops = 0

    def __init__(self, server, writer, seq=0, known=0, era=1):
        self.s, self.writer, self.seq, self.known, self.era = server, writer, seq, known, era

    @classmethod
    def op(cls):
        cls._ops += 1
        return f"op{cls._ops}"

    def tap(self, value, deliver=True):
        self.seq += 1
        tup = (self.writer, self.op(), self.seq, self.known, self.era, value)
        if not deliver:
            return tup
        return self.send(tup)

    def send(self, tup, latest=True):
        status, reason = self.s.put(*tup)
        if status == 409 and reason == "sequence" and latest:
            writer, _, _, base, era, value = tup
            self.writer = writer + "'"  # rotate writer
            self.seq = self.s.high.get(writer, 0) + 1
            status, reason = self.s.put(self.writer, self.op(), self.seq, base, era, value)
        if status == 409 and reason == "era":
            self.era = self.s.era  # W4: invalidate counters; carry only the newest pending OFF
            self.known = 0
            if not tup[5]:
                self.seq = 1
                self.writer = tup[0] + "@era"
                status, reason = self.s.put(self.writer, self.op(), self.seq, 0, self.era, False)
        self.known = max(self.known, self.s.version) if self.era == self.s.era else self.known
        return status, reason


# --- Round-3 orderings replayed at 1f06999 ---------------------------------------------------------------------------

# 1981a / 2041 with R14 working: two installations of one session get distinct writers (non-migrating journal key).
s = Server()
old, new = Install(s, "W-old", seq=100), Install(s, "W-new", seq=100)
for _ in range(20):
    old.tap(True), old.tap(False)
old.tap(True)
assert s.mine and new.tap(False) == (200, "ok") and not s.mine
print("CLOSED 1981a: new installation's first turn-off commits (fresh writer)")

# 1981a with an undetected clone (same writer, same reservation): R10 remints the latest tap once, automatically.
s = Server()
old, new = Install(s, "W", seq=100), Install(s, "W", seq=100)
for _ in range(20):
    old.tap(True), old.tap(False)
old.tap(True)
assert s.mine and new.tap(False) == (200, "ok") and not s.mine
print("CLOSED 1981a clone: 409 sequence -> remint -> OFF commits without further taps")

# 2041: delayed ON (A, 101, base 0) after B's OFF (distinct writers per W1/R14).
s = Server()
A, B = Install(s, "WA", seq=100), Install(s, "WB")
late_on = A.tap(True, deliver=False)
assert B.tap(False) == (200, "ok")
assert s.put(*late_on) == (409, "unseen") and not s.mine
print("CLOSED 2041: late ON of the other installation is fenced by last_off; OFF stands")

# 2041 residual: the closure depends on R14 giving the two installations different writers. With one shared writer
# and the ON tap numbered above the OFF tap, the server cannot tell the installations apart (same as d5cbce0).
s = Server()
X, Y = Install(s, "W", seq=100), Install(s, "W", seq=100)
X.seq = 101
late_on = X.tap(True, deliver=False)  # seq 102, tapped first, delayed
assert Y.tap(False) == (200, "ok")    # seq 101, tapped later
assert s.put(*late_on) == (200, "ok") and s.mine
print("NOTE 2041: closure is conditional on R14 (non-migrating key); a cloned writer still lets a late ON win")

# 1981b / 2042: journal lost, session survives -> fresh writer; OFF never compares base.
s = Server()
a = Install(s, "W", seq=79)
a.tap(True)  # seq 80, version 1
fresh = Install(s, "W2", seq=0, known=0)
assert fresh.tap(False) == (200, "ok") and not s.mine
print("CLOSED 1981b/2042: fresh writer's OFF commits")

# 1981c / 2043 (a): restore with the W4 barrier; client OFF with stale era/base -> era 409 -> carried OFF commits.
s = Server(mine=True)
c = Install(s, "W")
c.tap(True)
backup = s.snapshot()
c.tap(True)  # no-op ON, version 2, known 2
s.restore(backup, new_era=2)
assert c.tap(False) == (200, "ok") and not s.mine and c.era == 2
print("CLOSED 2043a: restored server is OFF; stale OFF is carried into era 2")

# 2043 (b): delayed seq-1 ON released after restore -> era 409; restored state is OFF.
s = Server()
c = Install(s, "W")
backup = s.snapshot()
held = c.tap(True, deliver=False)
c.tap(False)
s.restore(backup, new_era=2)
assert s.put(*held) == (409, "era") and not s.mine
print("CLOSED 2043b: old-era ON rejected before effects")

# 1982 (pending D-137): an unserved OFF from another writer still commits after a confirmed, announced ON.
s = Server()
A, B = Install(s, "WA"), Install(s, "WB")
held_off = A.tap(False, deliver=False)
assert B.tap(True) == (200, "ok") and s.mine
assert s.put(*held_off) == (200, "ok") and not s.mine
print("OPEN 1982 (pending D-137): 48 h old OFF still reverts B's confirmed ON")

# --- 2044 under W5: lock compatibility (PostgreSQL row-lock conflict table) ------------------------------------------

CONFLICTS = {  # PostgreSQL docs, "Conflicting Row-Level Locks"
    "KEY SHARE": {"UPDATE"},
    "SHARE": {"NO KEY UPDATE", "UPDATE"},
    "NO KEY UPDATE": {"SHARE", "NO KEY UPDATE", "UPDATE"},
    "UPDATE": {"KEY SHARE", "SHARE", "NO KEY UPDATE", "UPDATE"},
}


def wait_ms(request, held, hold_ms):
    """request/held: dict row -> mode. Wait = hold if any common row conflicts."""
    return hold_ms if any(r in held and held[r] in CONFLICTS[m] for r, m in request.items()) else 0


def consent_tx(actor, peer):  # W5: FOR SHARE accounts + friendship, FOR UPDATE own row and own writer
    return {f"acct:{actor}": "SHARE", f"acct:{peer}": "SHARE", "friendship": "SHARE",
            f"row:{actor}": "UPDATE", f"writer:{actor}": "UPDATE"}


RELEASE_MS, LOCK_CAP_MS, TTL_MS = 2000, 1000, 60000
friend_off = consent_tx("F", "V")


def viewer_get(friend_hold_ms, friend_active):
    held = friend_off if friend_active else {}
    w = wait_ms(consent_tx("V", "F"), held, friend_hold_ms)
    status = 503 if w > LOCK_CAP_MS else 200
    return RELEASE_MS, status, 0 + TTL_MS  # (release, status, receipt expiry from ingress t=0)


assert viewer_get(1100, True) == viewer_get(0, False)
print("CLOSED 2044 (consent endpoints): friend OFF holding 1.1 s does not change viewer GET release/status/expiry")


def confirm(ingress_ms, expiry_ms):  # W5: compare scheduled release with expiry
    return 410 if ingress_ms + RELEASE_MS >= expiry_ms else 200


assert confirm(TTL_MS + 200, TTL_MS) == 410  # independent of issuance at +50 or +350 ms
print("CLOSED 2044 receipts: confirm at GET ingress + 60.2 s gives 410 in both paired histories")

# F-T-028-2081 (pre-existing, out of consent endpoints): W5 keeps the friend's consent transaction share-locking the
# VIEWER's account row, and every non-consent viewer path takes FOR UPDATE on it (chat.ts:18/37 via
# friends.ts:70 lockAccounts, consent/routes.ts:118 call settings, friends.ts:123, safety, calls). No lock_timeout and
# no fixed release there, so the viewer's chat or settings latency depends on the friend's silent revoke.
chat_get = {"acct:F": "UPDATE", "acct:V": "UPDATE", "friendship": "KEY SHARE"}
settings_put = {"acct:V": "UPDATE"}
assert wait_ms(chat_get, friend_off, 1100) == 1100 and wait_ms(chat_get, {}, 1100) == 0
assert wait_ms(settings_put, friend_off, 1100) == 1100
print("FINDING 2081: friend's silent OFF (1.1 s hold) delays the viewer's chat GET / call-settings PUT by 1.1 s; "
      "idle twin 0 ms")

# F-T-028-2082: W5 pads the own PUT to t+2 s while R7 keeps one active PUT, so an OFF tapped right after an ON waits
# for the ON's padded reply. The ON commits at once and the friend's rising-edge hint is dispatched at commit.
on_tap, off_tap, commit_ms = 0, 100, 50
off_dispatch = max(off_tap, on_tap + RELEASE_MS)
friend_hint_at = commit_ms
exposure_before, exposure_now = 100, off_dispatch + commit_ms - friend_hint_at
assert off_dispatch == 2000 and exposure_now >= 2000 > exposure_before
print(f"FINDING 2082: OFF tapped at +100 ms dispatches at +{off_dispatch} ms; friend saw mutual for "
      f"~{exposure_now} ms (was ~RTT)")

# F-T-028-2083: W4 'refuse startup without that barrier' has no detector. A restore that skips the barrier keeps
# era 1 == external era 1, so a delayed exact retry of an undecided ON is served over the user's later OFF.
s = Server()
c = Install(s, "W")
c.tap(False)            # seq 1 OFF
backup = s.snapshot()   # backup: OFF, high 1
held = c.tap(True, deliver=False)  # seq 2 ON: unknown outcome, retried identically (R10)
assert s.put(*held) == (200, "ok")
c.tap(False)            # seq 3 OFF: the user's last action
s.__dict__.update(backup)  # restore WITHOUT the barrier: era unchanged
assert s.era == 1 and s.put(*held) == (200, "ok") and s.mine
print("FINDING 2083: restore without barrier is indistinguishable at startup; retried ON undoes the user's OFF")

# F-T-028-2084: W5 'independent per-viewer pool capacity'. With a shared pool of P connections saturated by
# unrelated load, the friend's consent transaction can hold the last connection for its full 2 s budget.
POOL, BUDGET_MS = 2, 2000


def viewer_status(friend_holds_connection, unrelated=1):
    free = POOL - unrelated - (1 if friend_holds_connection else 0)
    return 200 if free > 0 else 503  # waits past its own 2 s budget


assert viewer_status(False) == 200 and viewer_status(True) == 503
print("FINDING 2084: under pool saturation the friend's OFF decides the viewer's status (per-viewer pool "
      "reservation is not implementable with one shared pool as written)")
