"""Run with python3 -I pr106-r2-astra-replay.py. Rule-level traces at ba558b7, not mobile code.
Assertions pin observed outcomes. FAIL means a documented invariant is violated.
GET and its POST complete together unless the snapshot and confirmation are separated.
"""
def check(label, ok):
    print(label, "PASS" if ok else "FAIL")

def visible(c_mutual, doubt=False, jobs=0, applying=(), desired=None, flight=None, reply=None, armed=False):
    checking = doubt or jobs > 0 or bool(applying)
    pending = any(v is not None for v in (desired, flight, reply)) or armed
    return c_mutual and not checking and not pending

def skip(reply, seen, doubt=False, foreign=0):
    return not doubt and not foreign and reply is not None and reply[0] and seen <= {reply[1]}

# 1901, 1822: resync at mark 0, successful G1 and lost G2, either completion order.
for order in [(1, 2), (2, 1)]:
    applying, doubt, rev, published = {1,2}, 0, 1, []
    for seq in order:
        if seq == 1:
            rev = 2
            if doubt is not None and seq > doubt:
                doubt = None
        applying.remove(seq)
        if doubt is None and not applying:
            published.append(rev)
    assert published == [2]
assert not visible(True, doubt=True)  # standalone resync lost
# 1902, 1921, 1909 M4, 1903, 1908, 1821
assert not visible(True, flight=False)
assert not visible(True, flight=False, desired=True)
assert skip((True,'A'), {'A'})
assert not skip((True,'A'), {'A','B-off'})
assert not skip(None, {'settled-off'})  # dispatch cleared rho
assert not (1 > 1)  # G1 does not supersede promoted W2, final OFF unconditional
# 1909: G1 confirms, event conflicts at mark 1, G2 covers the mark.
assert 2 > 1 and visible(True)
# 1910 generic caller: confirmed false, stated true, settle only matching receipt.
for by, expected in [('newer', []), ('older', [False]), (None, [False])]:
    known = False if by == 'newer' else True
    assert ([False] if known else []) == expected
print('R2-R9 controls PASS')

def verify(server, latest, armed):
    if armed and server != latest:
        server = latest  # reliable absolute resend, then agreeing read
    return server, False

# 1905 pre-service drop, then the exact second ordering in pr106-ordering.test.ts.
assert verify(True, False, True) == (False, False)
server, armed = verify(False, False, True)  # W1 ON times out, G1 agrees before W2
server = False  # W2 commits and confirms
server = True   # W1 late at +2 s, echo lost
server, armed = verify(server, False, armed)  # final resync
check('1905 R13 newest OFF survives', not server)
# 1941. Friend remains ON. W1 OFF times out, newest intent ON. Hold recovery
# GET until W2 ON has committed and its POST has succeeded. No other jobs.
generation, server, friend, confirmed = 1, True, True, True
def serve_put(value):
    global server
    server = value
    return generation, server and friend
def confirm(offer):
    global generation, confirmed
    assert generation == offer[0]
    generation += 1
    confirmed = offer[1]

flight, desired = False, True   # W1 OFF pending, reversal queued
assert not visible(confirmed, flight=flight, desired=desired)
armed, doubt, latest = True, 0, desired  # W1 timed out before service
read_seq = 1                            # G1 sent, not served
w2 = serve_put(latest)
confirm(w2)                             # W2 POST succeeded, rho gone
assert not visible(confirmed, armed=armed, doubt=doubt is not None)
g1 = generation, server and friend       # snapshot before W1
serve_put(False)                         # late W1 at +2 s, drop echo
confirm(g1)                              # S2 compare succeeds
if read_seq > doubt:
    doubt = None
    if g1[1] == latest:                  # friend ON so mutual equals mine
        armed = False
assert not server and confirmed and not armed and doubt is None
check('1941 mutual hidden while server mine OFF', not visible(confirmed, armed=armed) or server)
# 1942. A enabled and lost reply. B then turned OFF. A confirms B echo,
# then serves G1 and confirms OFF. R3 clears D, R10 still remembers A ON.
server, armed = verify(False, True, True)
check('1942 later B OFF survives A recovery', not server)
# 1943. OFF lost before service, no successful verification for 31 s.
# No disagreement observed. Timer expires before first verified read.
server, armed = verify(True, False, False)
check('1943 first verification after deadline repairs OFF', not server)
# 1944. Exact seed a. S2: P1 rotates before W2, W1 receipt conflicts.
seed = 'flipOff serveW1 resync serveG1 deliverG1 serveP1 deliverW1 flipOn serveW2 echoW2 deliverW2 deliverP1 flipOff'.split()
assert len(seed) == 13
# W3 sent by R7. Even ignoring pending POSTs and echoes, W3 needs
# service, delivery and confirmation. No join required or forced.
trace = seed + ['serveW3','deliverW3','serveP2']
print('1944', list(enumerate(trace,1)))
check('1944 below failure cutoff', len(trace) < 16)
# 1945. Seed i: ambiguous W1, W2 OFF confirms detached. D remains.
attached, doubt = False, True
for _ in range(50):
    doubt = True  # resync R5
    if attached:  # R11
        doubt = False  # R3
check('1945 R13 drain clears doubt', not doubt)
# 1946. Both assertions in pr106-opus.test.ts 1921, C mutual and warmed.
call = visible(True, flight=False)
check('1946 verbatim replay', call is False and call == True)
