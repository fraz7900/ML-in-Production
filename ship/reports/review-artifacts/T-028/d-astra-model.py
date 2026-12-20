"""PR 75 at 38e45e9. Run python3 -B d-astra-model.py [901|903].
Independent finite model. Handles denote sealed records. No implementation or crypto tests.
No pushes. Each instance models one recipient's side shared by two sessions.
"""
from dataclasses import dataclass, replace
from itertools import product
from sys import argv

OFF, X, Y = (False, False, True), (True, False, True), (True, True, True)

@dataclass(frozen=True)
class Offer:
    bits: tuple
    base: int
    stamp: int  # dispatch metadata, never sent
    owner: int = 1
    path: int = 1
    key: int = 1
    expiry: int = 60
    authentic: bool = True

class Side:
    def __init__(self, initial=X):
        self.mine, self.peer = initial[:2]
        self.last, self.rev, self.gen = initial, 3, 7
        self.stamp, self.key, self.path = 0, 1, 1
        self.active = True

    def bits(self):
        return self.mine, self.mine and self.peer, True

    def own(self, value):
        self.stamp += self.mine != value
        self.mine = value

    def offer(self):
        return Offer(self.bits(), self.gen, self.stamp, key=self.key, path=self.path)

    def stored(self):
        return self.last, self.rev, self.gen

    def confirm(self, o, now=0, path=1, session=1):
        assert session in (1, 2)
        if not self.active or path != self.path:
            return 404
        if not o.authentic or (o.owner,o.path,o.key) != (1,path,self.key):
            return 409
        if now >= o.expiry:
            return 410
        if o.base != self.gen:
            return 409
        self.gen += 1
        self.rev += int(self.last != o.bits)
        self.last = o.bits
        return 200, self.rev

    def dispatch(self, job, mutual_check=True, base_check=True, exact=True):
        return (self.active and self.path == job.path
                and (not mutual_check or self.bits()[1])
                and (not exact or self.bits() == job.bits)
                and self.stamp == job.stamp and (not base_check or self.gen == job.base))

def checks():
    cases = 0
    for initial, n in product((X,Y,OFF), range(7)):
        for history in product((False,True), repeat=n):
            s = Side(initial)
            before = s.stored()
            pending = s.offer()
            for change in history:
                s.peer = change
                s.offer()  # dropped offer, or received with POST lost before commit
            assert s.stored() == before
            assert s.confirm(pending) == (200,3)  # current projection irrelevant
            assert s.confirm(s.offer(), session=2) == (200,3+(s.bits()!=initial))
            cases += 1
    print(cases, 'hidden histories, equality, cross-session recovery OK')
    for committed in (False,True):
        s = Side()
        s.peer = True
        y = s.offer()
        s.peer = False
        if committed:
            assert s.confirm(y) == (200,4)  # response lost
            assert s.stored() == (Y,4,8)
        s.key += 1
        assert s.confirm(y) == 409
        assert s.confirm(s.offer()) == (200,5 if committed else 3)
    s = Side()
    s.peer = True
    y = s.offer()
    s.peer = False
    assert not s.dispatch(y)
    x = s.offer()
    assert s.confirm(x,session=2) == (200,3)
    assert s.confirm(x) == s.confirm(y) == 409
    assert s.confirm(x,60) == 410
    before = s.stored()
    for invalid in (dict(authentic=False),dict(owner=2),dict(path=2),dict(key=2)):
        assert s.confirm(replace(s.offer(),**invalid),61) == 409
    assert s.confirm(s.offer(),60) == 410
    assert s.stored() == before
    old = s.offer()
    s.active = False
    assert s.confirm(old) == 404
    t = Side(OFF)
    t.path, t.last, t.rev, t.gen = 2,None,0,old.base
    assert t.confirm(old) == 404 and t.confirm(old,path=2) == 409
    assert t.confirm(t.offer(),path=2) == (200,1)
    s = Side()
    s.peer = True
    y = s.offer()
    s.own(False)
    s.own(True)
    assert not s.dispatch(y)  # 603
    print('loss before/after commit, historical confirm, replay, expiry, invalid binding, restart, removal, 603/605 OK')

def race(guard=True):
    s = Side()
    x = s.offer()               # live session GET before friend enables
    s.peer = True
    y = s.offer()               # hold the still-mutual job
    assert s.confirm(x) == (200,3)  # same X, generation changes
    assert s.dispatch(y,base_check=False)
    delivered = s.dispatch(y,base_check=guard)
    client = s.last
    if delivered and s.confirm(y) == 409:
        assert s.confirm(s.offer()) == (200,4)
        client = s.last
    print('901: healthy socket, no further writes, no foreground or reconnect')
    print('queued base', y.base, 'current base',s.gen,'dispatch',delivered,
          'confirmed',client,'server',s.bits())
    return client == s.bits()

def mutation():
    s = Side()
    s.peer = True
    y = s.offer()
    s.peer = False
    observed = s.dispatch(y), s.dispatch(y,mutual_check=False)
    print('903: 605 after revoke, baseline and single-guard mutant dispatch',observed)
    assert s.dispatch(y,mutual_check=False,exact=False)
    return observed[0] != observed[1]

if __name__ == '__main__':
    if len(argv) == 1:
        checks()
        race()
        print("Control with only the base dispatch check relaxed:")
        assert race(False)
        mutation()
    elif argv[1] == '901':
        assert race(), 'no delivery or recovery for the current mutual projection'
    elif argv[1] == '903':
        assert mutation(), '605 cannot distinguish removing only the mutual check'
