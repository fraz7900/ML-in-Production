"""From checkout root run python3 -I <this file>. Specification traces only.
Assertions pin observed outcomes including failures. No database or network required.
"""
import runpy

model = runpy.run_path("projects/yaarian/apps/mobile/docs/consent_schedule_count.py")
assert all(ok for _, ok in model["regression_cases"]())

class State:
    def __init__(self, on):
        self.on, self.version, self.high, self.off = on, 0, {}, {}

    def put(self, writer, seq, base, on):
        if seq <= self.high.get(writer, 0) or base > self.version:
            return 409
        self.high[writer] = seq
        if on and any(w != writer and v > base for w, v in self.off.items()):
            return 409
        self.version += 1
        self.on = on
        if not on:
            self.off[writer] = self.version
        return 200

for initial in (False, True):
    for delay in (2, 5, 31, 86400):
        for early_read in (False, True):
            s = State(initial)
            late = ('A', 1, 0, not initial)
            if early_read:
                assert s.on == initial
            assert s.put('A', 2, 0, initial) == 200
            snapshot = s.on  # G after W2 confirmation, friend remains ON
            assert s.put(*late) == 409  # no timer branch at any delay
            assert s.on == snapshot == initial
    s = State(initial)
    first = ('A', 1, 0, not initial)
    assert s.put(*first) == 200  # lose reply
    assert s.put('B', 1, s.version, initial) == 200
    assert s.put(*first) == 409 and s.on == initial
for reverse in (False, True):
    s = State(False)
    pair = [('A', 1, 0, True), ('B', 1, 0, False)]
    for w in pair[::(-1 if reverse else 1)]:
        s.put(*w)
    assert not s.on
    assert s.put('A', 2, s.version, True) == 200
s = State(True)
retry = ('A', 1, 0, False)  # dropped, detach, still owed at attach +31
assert s.on and s.put(*retry) == 200 and not s.on
assert model['drain'](False, True) == (True, False, 1)
n = len(model['SEEDS']['a'].split())
assert n == 13 and model['phase_end'](n, 2) == 15 < n + 9
print('Prior nine controls PASS under distinct sessions, continuous history and stated drain')

# 2041. Same session S, separate local reservations, delayed older enable.
s = State(False)
assert s.put('S', 1, 0, False) == 200
assert s.put('S', 101, 0, True) == 200 and s.on
print('2041 FAIL accepted OFF undone')
# 2042. Session survives loss of local sequence history, even after fresh GET.
s = State(False)
assert s.put('S', 80, 0, True) == 200
assert s.put('S', 1, s.version, False) == 409 and s.on
print('2042 FAIL OFF retired')
# 2043. Restore the original active friendship and session from backup.
s = State(True)
assert s.put('S', 1, 0, True) == 200
known = s.version
s = State(True)
assert s.put('S', 2, known, False) == 409 and s.on and known > s.version
# Also replay 1905 with rollback between W2 and W1.
s = State(False)
assert s.put('S', 2, 0, False) == 200
s = State(False)
assert s.put('S', 1, 0, True) == 200 and s.on
print('2043 FAIL stale base and lost fence')
# 2044. Paired timelines in ms from start of viewer GET. Viewer OFF.
def get(remaining_lock_hold):
    if remaining_lock_hold > 1000:
        return 2000, 503
    return 2000, 200
assert get(0) != get(1100)
# Even successful GETs can differ. Receipt issued after waiting, fixed
# release time. Confirmation checks at TTL + 200 ms from GET ingress.
def confirmed(issue_ms):
    return 410 if 200 >= issue_ms else 200
assert confirmed(50) != confirmed(350)
print('2044 FAIL identical release times, different status')
