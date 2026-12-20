"""PR 75 delta. Run with python3 -B from the repository root alongside both original models."""
from hashlib import sha256
from itertools import product
from pathlib import Path
from subprocess import check_output
import runpy

root = Path(__file__).parent
base, head = '38e45e9', '1b0358e'
doc = 'docs/revision-design-addendum-watermark.md'
def blob(ref, path=doc):
    return check_output(['git','show',ref+':projects/yaarian/'+path])

def suffix(ref, marker):
    data = blob(ref)
    assert data.count(marker) == 1
    return data[data.index(marker):]

assert check_output(['git','diff','--name-only',base,head]).decode().splitlines() == [
    'projects/yaarian/'+doc, 'projects/yaarian/docs/revision-design.md']
for marker, refs in [(b'## Approved test-list change', [base,head]),
                     (b'Keep the offer paired', ['fa063bb',base,head])]:
    entries = [suffix(ref,marker) for ref in refs]
    assert all(entry == entries[0] for entry in entries)
    print('D-111',refs,marker,len(entries[0]),'bytes identical through EOF',sha256(entries[0]).hexdigest())

# Re-run the pinned docs model in memory. misc.test.ts is now explicitly
# mentioned in rollout, so check its exclusion only within the approved list.
source = (root/'d-astra-docs.py').read_text()
source = source.replace("show('38e45e9',doc)", "show('1b0358e',doc)").replace(
    "show('38e45e9',path)", "show('1b0358e',path)").replace(
    "assert 'misc.test.ts' not in head", "assert 'misc.test.ts' not in head.split('## Approved test-list change')[1]").replace(
    "print('902',path,n,line)", "raise AssertionError((902,path,n,line))")
exec(compile(source,'d-astra-docs.py','exec'),{})
note = ' '.join(blob(head).decode().split())
for path in (doc,'docs/revision-design.md'):
    intro = ' '.join(blob(head,path).decode().split())[:3800]
    assert all(word in intro for word in ['D-108(a)','D-111','PR #80','D-053'])
for clause in ['withdraw builds older than the #76 parser','even to v1 consent clients',
               'of `connectEvents(options)` and `parseServerFrame(data)` on v1',
               'requires `yaarian.v2` on every connection and reconnect',
               'Generation equality is a confirmation check only.',
               'deliver the original offer and receipt unchanged',
               'Bypass both mutual and exact-projection checks through final send authorization']:
    assert clause in note
assert b'settings: CallSettingsState' in blob('a7edf81','packages/shared/src/signaling.ts')
print('902/904/905 approvals and rollout OK')

m = runpy.run_path(str(root/'d-astra-model.py'))
Side, X, Y = m['Side'],m['X'],m['Y']
assert not m['race']() and m['race'](False)
assert not m['mutation']()

class Revised(Side):
    def dispatch(self, job, *, authorized=True, mutant=False):
        return authorized and super().dispatch(job, base_check=False,
                  mutual_check=not mutant, exact=not mutant)

# Run the original checks with the new dispatch rule.
m['checks'].__globals__['Side'] = Revised
m['checks']()
s = Revised()
x = s.offer()
s.peer = True
job = s.offer()
assert s.confirm(x) == (200,3)
before = s.stored()
assert before == (X,3,8) and job.base == 7
wire = job if s.dispatch(job) else None
assert wire is job and s.stored() == before
assert s.confirm(wire) == 409 and s.stored() == before
assert s.confirm(s.offer()) == (200,4) and s.stored() == (Y,4,9)
print('901 original Y7 delivered, X3/gen8 intact on 409, fresh Y4/gen9')
s.peer = False
assert not s.dispatch(job) and s.dispatch(job,mutant=True)
assert not s.dispatch(job,authorized=False,mutant=True)
assert s.confirm(s.offer()) == (200,5)
t = Revised()
t.peer = True
job = t.offer()
t.peer = False
assert not t.dispatch(job) and t.dispatch(job,mutant=True)
assert t.stored() == (X,3,7) and t.confirm(t.offer()) == (200,3)
print('903/605 effective mutant sends a forbidden frame before any POST, clean recovery X3')

count = 0
for rotated, active, path_ok, socket, unchanged, mutual in product([False,True],repeat=6):
    s = Revised()
    x = s.offer()
    s.peer = True
    job = s.offer()
    if rotated:
        assert s.confirm(x) == (200,3)
    if not unchanged:
        s.own(False)
        s.own(True)
    if not path_ok:
        s.path += 1
    s.peer, s.active = mutual, active
    before = s.stored()
    assert s.dispatch(job,authorized=socket) == all([active,path_ok,socket,unchanged,mutual])
    assert before == s.stored()
    count += 1
print(count,'dispatch combinations, only generation ignored')
count = 0
for rotated, now, session in product([False,True],[0,59,60,61],[1,2]):
    expected = 410 if now >= 60 else 409 if rotated else (200,4)
    for n in range(7):
        for history in product([False,True],repeat=n):
            s = Revised()
            x = s.offer()
            s.peer = True
            y = s.offer()
            if rotated:
                assert s.confirm(x) == (200,3)
            assert s.dispatch(y)
            before = s.stored()
            for peer in history:
                s.peer = peer
                s.offer()  # lost, including any later re-enable
            assert s.confirm(y,now,session=session) == expected
            assert s.stored() == (before if expected in (409,410) else (Y,4,8))
            count += 1
print(count,'post-dispatch histories, no withdrawal-dependent response or mark')
count = 0
for n in range(7):
    for history in product([False,True], repeat=n):
        for final, lost in product([False,True], repeat=2):
            s = Revised()
            x = s.offer()
            s.peer = True
            job = s.offer()
            assert s.confirm(x) == (200,3)
            for peer in (*history,final):
                s.peer = peer
                s.offer()  # all intervening notifications lost
            assert s.dispatch(job) == final
            if final and not lost:
                assert s.confirm(job) == 409
            assert s.stored() == (X,3,8)
            assert s.confirm(s.offer()) == (200,4 if final else 3)
            count += 1
print(count,'queued histories, hidden cycles unchanged at fixed final projection and delivery')
