# Counting-model probe for client-sync.md 11.4 "508 / 79,081" (PR #106 review, Opus second reviewer).
# Two GETs (served, then delivered or lost); a delivered GET queues a POST (FIFO, one active): served then delivered or
# lost, or dropped before serve. Script actions resync/load interleave. Optional friend event offer.
import functools


def count(n_gets=2, script=True, post_dropped=True, get_lost=True, event=False):
    nact = n_gets + (1 if event else 0)

    @functools.lru_cache(None)
    def go(st, nscript, queue, active):
        moves = []
        if script and nscript < nact:
            moves.append(("script",))
        for i, s in enumerate(st):
            if s == 1:
                moves.append(("serve", i))
            if s == 2:
                moves.append(("deliver", i))
                if get_lost:
                    moves.append(("lose", i))
            if s == 5 and active == i:
                moves.append(("pserve", i))
                if post_dropped:
                    moves.append(("pdrop", i))
            if s == 6 and active == i:
                moves.append(("pdeliver", i))
                moves.append(("plose", i))
        if not moves:
            return 1
        total = 0
        for m in moves:
            s2 = list(st)
            q = list(queue)
            a = active
            ns = nscript
            if m[0] == "script":
                s2[nscript] = 1 if nscript < n_gets else 4  # an event offer arrives and queues its POST
                if nscript >= n_gets:
                    q.append(nscript)
                ns = nscript + 1
            else:
                i = m[1]
                if m[0] == "serve":
                    s2[i] = 2
                elif m[0] == "lose":
                    s2[i] = 3
                elif m[0] == "deliver":
                    s2[i] = 4
                    q.append(i)
                elif m[0] == "pserve":
                    s2[i] = 6
                else:
                    s2[i] = 7
                    a = None
            if a is None and q:
                a = q.pop(0)
                s2[a] = 5
            total += go(tuple(s2), ns, tuple(q), a)
        return total

    return go(tuple([0] * nact), 0, (), None)


if __name__ == "__main__":
    for kw in [dict(), dict(post_dropped=False), dict(get_lost=False), dict(script=False)]:
        print("two GETs", kw, count(**kw))
    print("two GETs + friend event (third script action, offer queues one POST)", count(event=True))
    print("two GETs + friend event as its own chain (serve, deliver|lose, POST)", count(n_gets=3))
    # Prints 508 / 306 / 351 / 1 / 29717 / 269076. The page claims 508 and 79,081.
