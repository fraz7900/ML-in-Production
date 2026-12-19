"""Run from the worktree with S pointing at fresh data/<name>. Install and build in S/head/projects/yaarian first."""
import os, pathlib, shutil, subprocess
P = pathlib.Path
s = P(os.environ["S"]).resolve()
assert s.parent == P.cwd()/"data"
r = P(__file__).resolve().parent
y = P("projects/yaarian")
b = y/"services/backend"
head = "7079e58"
base = "4362354"
os.environ.update(TMPDIR=str(s/"tmp"), YAARIAN_DB_TESTS="1", NO_COLOR="1")
media = "src/media.test.ts"
migration = "src/room-generation.test.ts"
def tree(tag, rev=head):
    dest = s/tag
    dest.mkdir()
    subprocess.run(["tar","-x","-C",dest],input=subprocess.check_output(["git","archive",rev,b]),check=True)
    (dest/y/"node_modules").symlink_to(s/"head"/y/"node_modules",target_is_directory=True)
    shutil.copy(s/"head"/y/"tsconfig.base.json",dest/y)
    return dest/b
def run(d,tag,*args):
    p = subprocess.run(["../../node_modules/.bin/vitest","run","--reporter=verbose",*args],
        cwd=d,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    (s/(tag+".log")).write_text(p.stdout)
    print(tag, "exit", p.returncode,flush=True)
    for line in p.stdout.splitlines():
        t = line.strip()
        if t.startswith(("Tests ", "AssertionError:", "FAIL ", "❯ src/",'+   ', '-   ')) or any(
            k in t for k in ["mixed envelope", "raw-empty.out", "F-T-019-502 all","against the real LiveKit","keeps existing calls"]):
            print(t,flush=True)
red = tree("red", "50c053e")
assert (red/"src/rooms/media.ts").read_bytes() == subprocess.check_output(["git","show",base+":"+str(b/"src/rooms/media.ts")])
run(red,"red",media,"-t","mixed envelope|raw-empty")
clean = tree("clean")
run(clean,"clean",media,migration)
for d,tag in [(red,"original-red"),(clean,"original-clean")]:
    f = "delta.review.test.ts"
    shutil.copy(r.parent/"1a-r2-astra"/f,d/"src")
    run(d,tag,"src/"+f,"-t","401")
for tag,rev,stmt in [
    ("nonce",head,"UPDATE room_provisioning SET nonce = 'changed' WHERE state = 'ambiguous'"),
    ("delete",head,"DELETE FROM room_provisioning WHERE state = 'ambiguous'"),
    ("accepted-base",base,"UPDATE calls SET accepted_at = NULL WHERE state = 'accepted'"),
    ("accepted-head",head,"UPDATE calls SET accepted_at = NULL WHERE state = 'accepted'"),
    ("release-head",head,"UPDATE room_provisioning SET released_at = now() WHERE state = 'ambiguous'"),
    ("noop011",head,None)]:
    d = tree(tag,rev)
    if stmt:
        with (d/"migrations/010_room_generation.sql").open("a") as out:
            out.write("\n"+stmt+";\n")
    else:
        (d/"migrations/011_inbox_probe.sql").write_text("SELECT 1;\n")
    run(d,tag,migration)
    if tag=="release-head":
        f = "t019-1a-r2-opus.review.test.ts"
        shutil.copy(r.parent/"1a-r2-opus"/f,d/"src")
        run(d,"release-control","src/"+f)
d = tree("fast")
m = d/"src/rooms/media.ts"
source = m.read_text()
assert source.count("RPC_TIMEOUT_MS = 2_000")==1
m.write_text(source.replace("RPC_TIMEOUT_MS = 2_000","RPC_TIMEOUT_MS = 200"))
run(d,"fast",media,"-t","F-T-019-502|F-T-019-456")
