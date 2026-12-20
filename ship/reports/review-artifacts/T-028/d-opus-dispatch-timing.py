"""PR #75 at 1b0358e: Opus second review model (F-T-028-1501).

Run: python3 -B -I d-opus-dispatch-timing.py

Finite model of one viewer side (viewer consent ON, warmed) and the friend's toggle.
Initial state: confirmed X at revision 3, generation 7, friend OFF.

Steps (one atomic step each, enumerated exhaustively up to MAX_LEN):
  E  friend enables  -> queue a friend mutual job (receipt minted at issue, base = generation now)
  R  friend revokes  -> silent, no job
  S  viewer GET snapshot (offer of current value at current generation, held by the client)
  C  viewer POSTs the held GET receipt -> observation ("read", value, result)
  D  dispatch head job; if it passes the dispatch checks it is delivered and the client posts
     its receipt immediately -> observation ("event", value, result)
  L  dispatch head job but the frame is lost (frozen socket) -> no observation

Designs:
  A  as written at 1b0358e: dispatch checks membership/mutual/exact projection/stamp only and
     delivers the ORIGINAL receipt (base captured at issue); confirm 409 on a stale base.
  P  pre-fix (38e45e9): dispatch also requires base == generation (drops otherwise).
  B  alternative: same checks as A, but the receipt is minted AT DISPATCH under the locks
     (base = generation at dispatch), for the projection just verified equal.

Only completed histories count (queue drained, no held offer, every 409 followed by a
successful read), so a later delivered re-enable event is part of the transcript.
Observations exclude timing. A viewer does know the times of its own S and C. "Tight window"
adversary: a viewer that keeps its S->C gap to about one round trip can treat "a friend toggle
fell strictly inside my own S->C window" as negligible. For each transcript we compare the
minimum number of friend toggles over all histories that produce it with the minimum over
histories with no friend toggle inside a viewer S->C window. If the second is larger, the
transcript reveals hidden toggles (a silent revoke) beyond what delivered events and reads show.

Also checked: 901 convergence (no loss, queue drained, every 409 followed by a read, friend
currently ON, yet the viewer's confirmed value is X) and the basic D-093 property that the
revision equals the number of value changes in the viewer's own confirmed sequence.
"""
OFF, ON = 0, 1
MAX_LEN = 11


def run(design, steps):
    f, last, rev, gen = OFF, OFF, 3, 7
    queue, held, obs = [], None, []
    in_window, toggles_in_window, flips = False, 0, 0
    owed_read = False
    lost = False
    confirmed_seq = [OFF]
    for s in steps:
        if s == 'E':
            if f == ON:
                return None
            f, flips = ON, flips + 1
            queue.append(gen)
            toggles_in_window += in_window
        elif s == 'R':
            if f == OFF:
                return None
            f, flips = OFF, flips + 1
            toggles_in_window += in_window
        elif s == 'S':
            if held is not None:
                return None
            held, in_window = (f, gen), True
        elif s == 'C':
            if held is None:
                return None
            value, base = held
            held, in_window = None, False
            if base == gen:
                gen += 1
                rev += last != value
                last = value
                confirmed_seq.append(value)
                obs.append(('read', value, rev))
                owed_read = False
            else:
                obs.append(('read', value, 409))
        elif s in 'DL':
            if not queue:
                return None
            base = queue.pop(0)
            if s == 'L':
                lost = True
                continue
            if f != ON:              # mutual and exact projection (Y) at dispatch
                continue
            if design == 'P' and base != gen:
                continue
            if design == 'B':
                base = gen           # minted at dispatch under the locks
            if base == gen:
                gen += 1
                rev += last != ON
                last = ON
                confirmed_seq.append(ON)
                obs.append(('event', ON, rev))
            else:
                obs.append(('event', ON, 409))
                owed_read = True
    changes = sum(a != b for a, b in zip(confirmed_seq, confirmed_seq[1:]))
    assert rev == 3 + changes, 'revision is not a function of the viewer\'s own confirmations'
    done = not queue and held is None and not owed_read
    stranded = done and not lost and f == ON and last == OFF
    return tuple(obs), flips, toggles_in_window, stranded, done


def explore(design):
    best_any = {}
    best_out = {}
    witness = {}
    stranded = []
    stack: list[tuple[str, ...]] = [()]
    while stack:
        steps = stack.pop()
        r = run(design, steps)
        if r is None:
            continue
        obs, flips, inside, strand, done = r
        if strand:
            stranded.append(steps)
        if not done:  # only completed histories: queue drained, no held offer, no owed read
            pass
        elif flips < best_any.get(obs, 99):
            best_any[obs] = flips
        if done and inside == 0 and flips < best_out.get(obs, 99):
            best_out[obs] = flips
            witness[obs] = steps
        if len(steps) < MAX_LEN:
            for s in 'ERSCDL':
                stack.append(steps + (s,))
    leaks = [(obs, best_any[obs], best_out[obs], witness[obs])
             for obs in best_out if best_out[obs] > best_any[obs]]
    return len(best_any), leaks, stranded


if __name__ == '__main__':
    results = {}
    for design in 'APB':
        n, leaks, stranded = explore(design)
        results[design] = (leaks, stranded)
        print(f'design {design}: {n} transcripts, {len(leaks)} tight-window leaks, '
              f'{len(stranded)} stranded (901-type) histories')
        if leaks:
            obs, a, o, w = min(leaks, key=lambda x: len(x[3]))
            print('   example', ''.join(w), 'transcript', obs, f'min toggles any={a} tight-window={o}')
        if stranded:
            print('   example stranded', ''.join(min(stranded, key=len)))
    leaks_a, stranded_a = results['A']
    leaks_p, stranded_p = results['P']
    leaks_b, stranded_b = results['B']
    assert not stranded_a and not stranded_b and stranded_p, '901 convergence expectation'
    assert not leaks_p and not leaks_b, 'P and B are expected free of the timing inference'
    assert leaks_a, 'expected: design A leaks under the tight-window assumption'
    print('F-T-028-1501 reproduced: the 1b0358e dispatch rule (original receipt, stale base) lets a '
          '409 date an event before the viewer\'s own read; minting at dispatch removes it and still '
          'fixes 901.')
