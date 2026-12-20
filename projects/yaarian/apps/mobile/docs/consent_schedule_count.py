"""Counting model for client-sync.md section 11.4, scenario S1 (D-126, D-130). Run: python3 -I <this file>.

An abstract model, used only to size the explorer's budget; the explorer pins its own measured counts.
S1: C = (on, mutual) at revision 1; the server holds mine off (another session, its echo lost).
Script: `resync` is sent at the start (it marks doubt at seq 0), `load` is one free script choice.
Choices, one per step:
- serve(G) snapshots the server generation; deliver(G) queues its POST; lose(G) is a fault.
- POSTs run FIFO, one at a time. pserve commits (success when the read's generation is current, which
  rotates it; else 409 conflict) and may happen after the client gave up (late commit). pdeliver hands the
  result to the client; pfail (a fault) is a lost or timed-out POST, before or after pserve.
- fire starts the backed-off read; it is a choice only while the fire budget lasts.
Budgets per schedule (11.4): at most 1 fault, no fire; joins are not modelled (the explorer pins those).
Client reactions follow R3 and R4: success clears doubt when the read was sent after it; a conflict marks
doubt at the read's start and repeats at once up to SUPERSEDED_LIMIT; a fault on a read that covers the
doubt (or on a POST) backs off, which freezes a timer once the fire budget is spent.
"""

from functools import cache
from math import comb

SUPERSEDED_LIMIT = 3
FAULTS = 1
FIRES = 0  # timers stay frozen until the reliable drain (11.4); FIRES = 1 gives 70,989

NAMES = ("gen", "reads", "queue", "post", "zombies", "doubt", "run", "faults", "fires", "timer", "load_left")

# A read: (seq, phase, generation served at). Phases: s sent, v served, q queued, p posting, x done.
# A POST: (read seq, committed result or "", client gave up). Result: "ok" or "409".


@cache
def explore(state: tuple) -> tuple[int, int]:
    """Returns (number of complete schedules, longest schedule) from this state."""
    successors = list(moves(state))
    if not successors:
        return 1, 0
    total, longest = 0, 0
    for nxt in successors:
        count, length = explore(nxt)
        total += count
        longest = max(longest, length + 1)
    return total, longest


def moves(state: tuple):  # noqa: C901 - one branch per event kind keeps the model readable
    gen, reads, queue, post, zombies, doubt, run, faults, fires, timer, load_left = state
    del run  # used by `deliver`

    def with_(**changes):
        values = dict(zip(NAMES, state, strict=True))
        values.update(changes)
        return start_post(tuple(values[name] for name in NAMES))

    def send(reads_now: tuple) -> tuple:
        return (*reads_now, (len(reads_now) + 1, "s", -1))

    if load_left:
        yield with_(reads=send(reads), load_left=False)
    for index, (seq, phase, served_at) in enumerate(reads):
        if phase == "s":
            yield with_(reads=replace(reads, index, (seq, "v", gen)))
        if phase == "v":
            yield with_(reads=replace(reads, index, (seq, "q", served_at)), queue=(*queue, index))
            if faults < FAULTS:
                covers = doubt is not None and seq > doubt
                lost = replace(reads, index, (seq, "x", served_at))
                yield with_(reads=lost, faults=faults + 1, timer=timer or covers)
    if post is not None:
        index, result, gave_up = post
        seq, _, served_at = reads[index]
        if result == "":
            committed = "ok" if served_at == gen else "409"
            yield with_(post=(index, committed, gave_up), gen=gen + (committed == "ok"))
        if result != "" and not gave_up:
            yield deliver(state, with_, index, result)
        if faults < FAULTS and not gave_up:
            mark = max(doubt if doubt is not None else -1, seq - 1)
            done = replace(reads, index, (seq, "x", served_at))
            if result == "":  # the client gave up first: the server may still commit later
                late = (*zombies, served_at)
                yield with_(reads=done, post=None, zombies=late, faults=faults + 1, doubt=mark, timer=True)
            else:
                yield with_(reads=done, post=None, faults=faults + 1, doubt=mark, timer=True)
    for position, served_at in enumerate(zombies):
        rest = zombies[:position] + zombies[position + 1 :]
        yield with_(zombies=rest, gen=gen + (served_at == gen))
    if timer and fires < FIRES:
        yield with_(reads=send(reads), timer=False, fires=fires + 1)


def deliver(state: tuple, with_, index: int, result: str) -> tuple:
    reads, doubt, run = state[1], state[5], state[6]
    seq, _, served_at = reads[index]
    done = replace(reads, index, (seq, "x", served_at))
    if result == "ok":
        cleared = doubt is not None and seq > doubt
        return with_(reads=done, post=None, doubt=None if cleared else doubt, run=0 if cleared else run)
    mark = max(doubt if doubt is not None else -1, seq - 1)
    if run < SUPERSEDED_LIMIT:
        return with_(reads=(*done, (len(done) + 1, "s", -1)), post=None, doubt=mark, run=run + 1)
    return with_(reads=done, post=None, doubt=mark, timer=True)


def start_post(state: tuple) -> tuple:
    gen, reads, queue, post, *rest = state
    if post is not None or not queue:
        return state
    index = queue[0]
    seq, _, served_at = reads[index]
    reads = replace(reads, index, (seq, "p", served_at))
    return (gen, reads, queue[1:], (index, "", False), *rest)


def replace(items: tuple, index: int, item) -> tuple:
    return items[:index] + (item,) + items[index + 1 :]


if __name__ == "__main__":
    # Fields as NAMES: G1 (the resync read) is sent and its doubt mark is seq 0; `load` is still to come.
    start = (0, ((1, "s", -1),), (), None, (), 0, 0, 0, 0, False, True)
    schedules, longest = explore(start)
    print(f"S1 schedules: {schedules}, longest: {longest} choices")


def regression_cases():
    """Adapted from the #106 round-two Astra replay and Opus O1-O4 and budget traces."""
    for initial in (False, True):
        # 1905/1941: lose W1 before service, confirm W2, snapshot G, late W1, confirm G.
        first = ("A", 1, 0, not initial)
        reversal = ("A", 2, 0, initial)
        yield "1941" if initial else "1905", run(initial, [reversal, first]) == initial
        # 1942/1961: A committed, lost reply, B reversed, A recovers (echo optional).
        other = ("B", 1, 1, initial)
        yield "1942/1961", run(initial, [first, other, first]) == initial
    # 1983: these three sizing examples assume retry/attach and prefix transfer.
    # Only the future client and explorer tests exercise those behaviours.
    yield "1943", run(True, [("A", 1, 0, False)], detached=True) is False
    yield "1944/1962", phase_end(len(SEEDS["a"].split()), 2) == 15
    yield "1945", drain(False, True) == (True, False, 1)
    yield "1981c/2043 future base OFF", not run(True, [("A", 2, 1, False)])
    yield "2041 shared login", not run(False, [("B", 1, 0, False), ("A", 101, 0, True)])
    yield "2042 fresh journal", not run(False, [("A", 80, 0, True), ("B", 1, 1, False)])
    off = ("B", 1, 0, False)
    stale = ("A", 1, 0, True)
    yield "unseen OFF", not run(False, [off, stale])
    yield "observed OFF", run(False, [off, stale, ("A", 2, 1, True)])
    yield "same writer", run(True, [off, ("B", 2, 0, True), off])


def run(mine, writes, detached=False):
    """Single-era W3 state effects only. Inputs already have installation writers. No client or op ledger."""
    high, last_off, version = {}, {}, 0
    if detached:
        assert drain(False, True)[0]
    for writer, seq, base, value in writes:
        if seq <= high.get(writer, 0):
            continue
        high[writer] = seq
        if value and (base > version or any(w != writer and v > base for w, v in last_off.items())):
            continue
        version += 1
        mine = value
        if not mine:
            last_off[writer] = version
    return mine


def drain(attached, doubt):
    """Isolated 1945 tail after W2 and POST settle. Count reads before final resync."""
    reads = 0
    if not attached:
        attached = True
        if doubt:
            reads += 1
            doubt = False  # reliable attach read and confirmation
    return attached, doubt, reads


def phase_end(length, deviations):
    return length + deviations


# Canonical prefixes. +/- flip, s/d serve/deliver, e echo, x loss, r resync, l load.
# B+/- is one external committed write, E its echo, p a POST, [] a join.
SEEDS = {
    "a": "- sW1 r sG1 dG1 sp1 dW1 + sW2 e2 dW2 dp1 -",
    "b": "- sW1 dW1 sp1 + sW2 e2 dW2 dp1 -",
    "c": "sG1 dG1 l sp1 sG2 [dp1+xG2]",
    "d": "- sW1 + e1 dW1",
    "e": "- sW1 e1 sp1 dp1 B+ E sp2 dp2 dW1 -",
    "f": "+ sW1 B- E sp1 dp1 - + dW1",
    "g": "+ sW1 e1 r dW1 xp1 sG1 dG1 sp2 dp2 - sW2 e2 sp3 dp3 dW2 +",
    "h1": "- xW1",
    "h2": "+ - xW1 sW2 dW2 sp1 dp1 sW1",
    "i": "+ - detach sW1 xW1 sW2 dW2 sp1 dp1",
    "j": "friendOn E - + friendOff",
    "k1": "B+ E xp1 sG1 dG1 xp2",
    "k2": "sG1 dG1 sp1 dp1",
    "k3": "sG1 dG1 xp1",
    "k4": "+ sW1 e1 dW1 sp1 - sW2 dW2 dp1 +",
}


if __name__ == "__main__":
    failures = [label for label, ok in regression_cases() if not ok]
    assert not failures, failures
    slots = 0
    for name, trace in SEEDS.items():
        d = 2 if name in ("a", "b", "c", "d") else 1
        end = phase_end(len(trace.split()), d)
        slots += sum(comb(end, i) for i in range(d + 1))
        print(name, end)
    assert (schedules, longest, len(SEEDS), slots) == (426, 13, 15, 372)
    print(f"{len(SEEDS)} seeds, {slots} deviation position sets")
