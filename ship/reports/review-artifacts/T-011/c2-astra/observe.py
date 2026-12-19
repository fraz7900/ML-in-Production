"""Supplement replay.py. From the same scratch root run after replay.py dan early route.
Create three instrumented copies. Print only counts, statuses and booleans."""
from pathlib import Path
import shutil,subprocess
base=Path.cwd().parents[1]
assert "data" in base.parts
for case,marker,statement in [
("dan","assert(carol.events.frames",'''console.log("OBSERVED unrelated Alice/Bob chats at Dan",dan.events.frames.filter(f=>f.type==="chat.message" && f.message.friendshipId===friendshipId).length);'''),
("early",'await to.events.wait("chat.message"', '''if (from === b && text.startsWith("Hello")) {
 const state=success(await from.http.request({method:"GET",path:"/v1/friendships/"+friendshipId+"/call-consent"},CallConsentState),"observe");
 console.log("OBSERVED warmedUp at 1+1",state.warmedUp);
}'''),
("route","assert(carol.events.frames",'''console.log("OBSERVED POST /v1/calls/random", (await fetch(new URL("/v1/calls/random",base),{method:"POST"})).status);''')]:
    dest=base/("observe-"+case)
    shutil.copytree(base/("probe-"+case),dest,symlinks=True)
    path=dest/"scripts/e2e-consent-call.ts"
    src=path.read_text()
    assert src.count(marker)==1
    path.write_text(src.replace(marker,statement+"\n    "+marker))
    proc=subprocess.run(["node","--import","tsx","scripts/e2e-consent-call.ts"],cwd=dest,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    (dest/"observed.log").write_text(proc.stdout)
    print(case,proc.returncode,[line for line in proc.stdout.splitlines() if line.startswith("OBSERVED")],flush=True)
