"""PR #106 round 2 (Opus), F-T-028-1905 (not fixed) and F-T-028-1961: R10 at ba558b7, encoded as worded.

Run: python3 -I pr106-r2-opus-r10.py   (exit 1 = at least one ordering breaks R7/R13 or D-130 (3))

R10 (client-sync.md 11.3): an ambiguous PUT retires its gen, enters `armed` and doubt. While armed, every
verified read that disagrees with the newest own intent re-sends that intent once, and one more verified read
follows. `armed` ends at the first verified read that agrees, or LATE_COMMIT_MS (30 s) after the last ambiguous
failure with no disagreement since. R11: no GET while detached; attach starts one read.
R13: at the end the server's `mine` equals each session's newest own intent (only exception: D-130 (3), an
ENABLE lost to another session's turn-off whose echo has not arrived). R7: a turn-off is never lost.
Only what R10 and R11 say is modelled; everything else (confirmations, echoes) succeeds in arrival order.
"""

import sys

LATE_COMMIT_MS = 30_000


class Server:
    def __init__(self, mine: bool) -> None:
        self.mine = mine

    def commit(self, value: bool) -> None:
        self.mine = value


class Session:
    def __init__(self, name: str, server: Server) -> None:
        self.name, self.server = name, server
        self.newest: bool | None = None
        self.armed = False
        self.deadline = 0
        self.disagreed = False
        self.attached = True

    def intend(self, value: bool) -> None:
        self.newest = value

    def ambiguous(self, now: int) -> None:
        self.armed, self.deadline, self.disagreed = True, now + LATE_COMMIT_MS, False

    def tick(self, now: int) -> None:
        if self.armed and now >= self.deadline and not self.disagreed:
            self.armed = False  # "after LATE_COMMIT_MS ... with no disagreement since"

    def verified_read(self, now: int) -> None:
        assert self.attached, "R11: no GET while detached"
        self.tick(now)
        if not self.armed:
            return
        if self.server.mine == self.newest:
            self.armed = False  # "ends at the first verified read that agrees"
            return
        self.disagreed = True
        assert self.newest is not None
        self.server.commit(self.newest)  # re-send the newest intent once (absolute set)
        self.verified_read(now)  # "one more verified read follows it": it agrees, armed ends


def verdict(title: str, server: Server, sessions: list[Session]) -> bool:
    bad = [s for s in sessions if s.newest is not None and s.newest != server.mine]
    print(f"{title}\n  server mine = {server.mine}; newest intents = "
          + ", ".join(f"{s.name}: {s.newest}" for s in sessions))
    for s in bad:
        kind = "TURN-OFF LOST (fails open)" if s.newest is False else "ENABLE LOST"
        print(f"  VIOLATION R13 for {s.name}: {kind}")
    return not bad


def o1_late_commit_after_agreeing_read() -> bool:
    """1905 case (2) with the verifying read before the late commit: well inside 30 s."""
    server = Server(False)
    a = Session("A", server)
    a.intend(True)       # t=0    flip(true): W1(true) sent
    a.ambiguous(100)     # t=0.1s  W1 network error, not yet served (stuck in a proxy / socket buffer)
    a.intend(False)      # t=0.2s  flip(false): slot free (W1's gen retired), W2(false) sent
    server.commit(False)  # t=0.3s W2 served and confirmed: C = off
    a.verified_read(1_000)  # t=1s  backoff/verifying read: server off == newest off -> armed ENDS
    server.commit(True)  # t=2s    W1 served late: commits mine = on; its echo is confirmed: C = on
    a.tick(31_000)
    return verdict("O1 single session: late commit 1.9 s after an agreeing verified read", server, [a])


def o2_detached_window_expires() -> bool:
    """R11 x R10: detached, no read is allowed, so the 30 s window lapses with no disagreement seen."""
    server = Server(False)
    a = Session("A", server)
    a.intend(True)
    a.ambiguous(100)
    a.intend(False)
    server.commit(False)  # W2 confirmed
    a.attached = False    # t=0.4s user leaves the friend screen: detach (no GET, R11)
    server.commit(True)   # t=5s W1 late commit; its echo arrives detached: doubt, refresh owed, no POST
    a.tick(30_100)        # no verified read was possible, no disagreement: armed ends at 30.1 s
    a.attached = True     # t=40s attach: exactly one read
    a.verified_read(40_000)
    return verdict("O2 detached: W1 commits at 5 s, window lapses at 30.1 s, attach at 40 s", server, [a])


def o3_resend_overrides_other_session_turn_off() -> bool:
    """Two sessions of one user: A's re-send of an ENABLE overwrites B's later turn-off (fails open)."""
    server = Server(False)
    a, b = Session("A", server), Session("B", server)
    a.intend(True)
    server.commit(True)   # t=0     W1(true) served and committed
    a.ambiguous(100)      # t=0.1s  A's connection drops before the reply: ambiguous; A stays offline
    b.intend(False)       # t=2s    the user turns consent off on device B
    server.commit(False)  #         B's PUT commits; B's echo to A is dropped (A offline, M1 best-effort)
    a.verified_read(5_000)  # t=5s  A back online: verified read OFF disagrees with A's newest ON -> re-send ON
    return verdict("O3 two sessions: A re-sends ON over B's later turn-off", server, [a, b])


def o4_resend_overrides_other_session_enable() -> bool:
    """Mirror of O3: A's re-send of a turn-off loses B's later enable, outside the D-130 (3) case."""
    server = Server(True)
    a, b = Session("A", server), Session("B", server)
    a.intend(False)
    server.commit(False)
    a.ambiguous(100)
    b.intend(True)
    server.commit(True)
    a.verified_read(5_000)
    return verdict("O4 two sessions: A re-sends OFF over B's later enable", server, [a, b])


if __name__ == "__main__":
    results = [o1_late_commit_after_agreeing_read(), o2_detached_window_expires(),
               o3_resend_overrides_other_session_turn_off(), o4_resend_overrides_other_session_enable()]
    sys.exit(0 if all(results) else 1)
