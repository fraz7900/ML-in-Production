"""REVIEW: how long a blocked call stays live, by the timers of the code alone (no database).
Repair: timer every 1 s, skipped while busy; hold H; then retry_at = end + (n + 1) s (media.ts postponeCleanup, attempts n before it).
Loop: every 3 s, waits at most 0.25 s. The block falls anywhere in the first hold, or in hold k (k earlier attempts)."""
import math
import random

random.seed(41)


def trial(hold: float, first: int, drift: bool = False) -> float:
    attempts = first
    repair_phase = random.random()
    start = repair_phase
    block = start + random.random() * hold
    look = block + random.random() * 3.0
    while True:
        end = start + hold
        attempts += 1
        due = end + min(attempts, 30)
        next_start = due + random.random() if drift else repair_phase + math.ceil(due - repair_phase)
        while look < next_start:
            if look + 0.25 >= end:
                return max(look, end) - block
            look += 3.0 + (random.random() * 0.1 if drift else 0.0)
        start = next_start


for hold in (4.2, 5.7, 6.0):
    for first in (0, 2):
      for drift in (False, True):
        times = sorted(trial(hold, first, drift) for _ in range(200_000))
        pick = lambda q: times[int(q * (len(times) - 1))]
        print(f"hold {hold} s, {first} earlier attempts, timers {'drift' if drift else 'in step'}: median {pick(.5):.1f} s, 95% {pick(.95):.1f} s, 99% {pick(.99):.1f} s, longest {times[-1]:.1f} s, over 20 s: {100 * sum(t > 20 for t in times) / len(times):.2f}%")
