"""Run from worktree root with S = absolute scratch containing head/projects/yaarian after npm ci and typecheck."""
import os, pathlib, shutil, subprocess
P = pathlib.Path
R = P(__file__).resolve().parent
S = P(os.environ["S"])
assert S.parent == P.cwd()/"data" and not S.is_symlink()
os.environ.update(TMPDIR=str(S/"tmp"), YAARIAN_DB_TESTS="1", NO_COLOR="1")
y = P("projects/yaarian")
b = y/"services/backend"
def copy(tag, rev):
    root = S/tag
    root.mkdir()
    subprocess.run(["tar","-x","-C",root],input=subprocess.check_output(["git","archive",rev,str(b)]),check=True)
    (root/y/"node_modules").symlink_to(S/"head"/y/"node_modules", target_is_directory=True)
    shutil.copy(S/"head"/y/"tsconfig.base.json",root/y)
    return root/b
def run(d, tag, *args):
    result = subprocess.run(["../../node_modules/.bin/vitest","run","--reporter=verbose",*args],cwd=d,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    (R/(tag+".log")).write_text(result.stdout)
    print(tag, result.returncode, [l.strip() for l in result.stdout.splitlines() if l.strip().startswith("Tests ")],flush=True)
files = ("src/media.test.ts","src/room-generation.test.ts")
def originals(d,tag):
    for f in ["transport.review.test.ts","controls.review.test.ts"]:
        shutil.copy(R.parent/"1a-astra"/f,d/"src")
    shutil.copy(R.parent/"1a-opus/t019-1a-opus-repro.test.ts",d/"src")
    shutil.copy(R/"delta.review.test.ts",d/"src")
    run(d,tag+"-original","src/transport.review.test.ts","src/controls.review.test.ts","src/t019-1a-opus-repro.test.ts")
    run(d,tag+"-delta","src/delta.review.test.ts")
red=copy("red","fdedeef")
run(red,"red",*files)
originals(red,"red")
d=copy("mut","4362354")
run(d,"noop",*files)
originals(d,"head")
pre=copy("pre","8eaabaa")
shutil.copy(R.parent/"1a-astra/upgrade.review.test.ts",pre/"src")
sql=d/"migrations/010_room_generation.sql"
os.environ["MIGRATION"]=str(sql)
run(pre,"upgrade","src/upgrade.review.test.ts")
# Test sensitivity to corruption of a pre-existing attempt in isolated test schemas.
orig=sql.read_text()
try:
    sql.write_text(orig+"\nUPDATE room_provisioning SET nonce = 'changed' WHERE state = 'ambiguous';\n")
    run(d,"mut-upgrade",files[1])
    run(pre,"mut-upgrade-original","src/upgrade.review.test.ts")
finally:
    sql.write_text(orig)
m=d/"src/rooms/media.ts"
source=m.read_text()
for tag,a,z in [
 ("roomsDefault","z.array(roomReply)","z.array(roomReply).default([])"),
 ("partsDefault","z.array(participantReply)","z.array(participantReply).default([])"),
 ("roomNameNoMin","name: z.string().min(1)","name: z.string()"),
 ("partIdentNoMin","identity: z.string().min(1)","identity: z.string()"),
 ("sendFencedDiscard","return { sid: await services.media.open(callId, nonce) };","await services.media.open(callId, nonce); return {};"),
 ("dupFirst",'if (named.length > 1) throw new HttpError(503, "internal");',""),
 ("partSidNoMin","sid: z.string().min(1) });","sid: z.string() });"),
 ("partIdentOpt","identity: z.string().min(1)","identity: z.string().min(1).optional()"),
 ("removeWideGrant",'"RemoveParticipant", { roomAdmin: true, room }','"RemoveParticipant", { roomCreate: true, roomAdmin: true, room }'),
 ("partsWideGrant",'"ListParticipants", { roomAdmin: true, room }','"ListParticipants", { roomList: true, roomAdmin: true, room }'),
 ("occupiedLoose","return participantsReply.parse(await rpc(\"ListParticipants\", { roomAdmin: true, room: callId }","return z.object({participants:z.array(z.unknown())}).parse(await rpc(\"ListParticipants\", { roomAdmin: true, room: callId }"),
 ("follow",'redirect: "manual"','redirect: "follow"'),
 ("probeFirst",".filter((candidate) => candidate.name === callId)",".slice(0,1)"),
 ("removeSwallow",'{ room, identity });','{ room, identity }).catch(() => undefined);'),
 ("roomsSwallow","{ names })).rooms","{ names }).catch(() => ({rooms:[]}))).rooms"),
 ("sidNoMin","sid: z.string().min(1), metadata","sid: z.string(), metadata"),
 ("fastTimeout","RPC_TIMEOUT_MS = 2_000","RPC_TIMEOUT_MS = 200"),
 ("noTimeout","signal: AbortSignal.timeout(RPC_TIMEOUT_MS),","")]:
    assert source.count(a)==1,tag
    try:
        m.write_text(source.replace(a,z))
        run(d,"mut-"+tag,*files)
        if tag=="fastTimeout": run(d,"mut-fastTimeout-original","src/controls.review.test.ts")
    finally:
        m.write_text(source)
