"""From projects/yaarian under lock b. Use copies only."""
from pathlib import Path
import subprocess as sp
here = Path(__file__).resolve().parent
source = Path("infra/server/yaarian.sh").resolve()
table = Path("scripts/server-command.test.ts").read_text().replace("../../../data/h6/","./")
script = source.read_text()
def run(name, text, pattern=None, expect_red=False):
    path=here/(name+".mts")
    path.write_text(text.replace("../infra/server/yaarian.sh",source.as_uri()))
    args=["node","--test","--test-isolation=none","--test-reporter=tap"]
    if pattern:
        args.extend(["--test-name-pattern",pattern])
    r=sp.run([*args,str(path)],capture_output=True,text=True)
    print(name,r.returncode,flush=True)
    if pattern:
        lines=[l.strip() for l in r.stdout.splitlines() if "ok " in l and pattern in l]
        print(lines,flush=True)
        assert lines and any(l.startswith("not ok") for l in lines)==expect_red
    else:
        print(r.stdout,r.stderr)
    assert r.returncode==int(expect_red)
def mutate(old,new):
    assert table.count(old)==1
    return table.replace(old,new)
# 1: remove all exited containers even if another image ran there.
# 2: a judge that considers only the target, not retained unreadable images.
# 3: misattribute an inspection failure to the typed alias for every image.
for name,old,new,pattern in [
  ("exited","one.image !== id(name)","one.image !== id(name) && (one as any).state !== 'exited'","the steps by hand keep"),
  ("target","[x, ...counting].some","[x].some","the judge forbids")]:
    run(name+"Control",table,pattern)
    run(name,mutate(old,new),pattern,True)
head=table.split('describe("yaarian.sh"')[0]
helper=table[table.index("  const removeByHand"):table.index('  it("the steps by hand keep')]
cases=head+helper+(here/"checks.mts").read_text()
run("extra",cases)
wrong=here/"wrong-tag.sh"
guard='[[ $image != "$1" || -z ${2:-} ]]'
assert script.count(guard)==1
wrong.write_text(script.replace(guard,'[[ -z ${2:-} ]]'))
replaced=lambda text:text.replace("../infra/server/yaarian.sh",wrong.as_uri())
run("tagPositiveOnly",replaced(table),"the typed tag is said")
run("tagNegative",replaced(cases),"failed inspection distinguishes",True)
