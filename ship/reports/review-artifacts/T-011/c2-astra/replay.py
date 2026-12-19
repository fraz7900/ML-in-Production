"""From a fresh git archive under data/<name>/projects/yaarian at 892562d,
run npm ci --ignore-scripts and npm run build:shared with scratch-local TMPDIR
and npm cache, then python3 /path/to/replay.py [case ...]. Requires local media
stack. Only new scratch copies are mutated. Exit 1 for any unexpected pass.
"""
import os,sys,shutil,subprocess
from pathlib import Path
root=Path.cwd()
assert root.parts[-2:]==("projects","yaarian") and "data" in root.parts
assert Path(os.environ["TMPDIR"]).resolve().is_relative_to(root.parents[1]) or root.is_relative_to(Path(os.environ["TMPDIR"]).resolve())
src="services/backend/src/"
identity=src+"rooms/routes.ts"
media="scripts/e2e-media.ts"
cases={
"phone":(identity,'newOpaqueId("cp")','newOpaqueId("cp_2025550100")'),
"install":(identity,'newOpaqueId("cp")','newOpaqueId("cp_" + (await db.query("SELECT install_id FROM accounts WHERE id=$1", [me])).rows[0].install_id)'),
"early":(src+"consent/routes.ts","}, config.warmup, now)", "}, {...config.warmup, minMessagesEach: 1}, now)"),
"route":(src+"app.ts",'registerCalls(app, services);','registerCalls(app, services);\n  app.post("/v1/calls/random", async () => ({ paired: true }));'),
"dan":(src+"delivery.ts",'for (const account of accounts) {','if (body.type === "chat.message" && !accounts.includes([...this.listeners.keys()][3])) accounts.push([...this.listeners.keys()][3]);\n    for (const account of accounts) {'),
"carol":(src+"delivery.ts",'for (const account of accounts) {','if (body.type === "chat.message") accounts.push([...this.listeners.keys()][2]);\n    for (const account of accounts) {'),
"audio0":(media,'await source.captureFrame(frame);','if (source !== sources[0]) await source.captureFrame(frame);'),
"audio1":(media,'await source.captureFrame(frame);','if (source !== sources[1]) await source.captureFrame(frame);'),
"extra":(src+"app.ts",'return reply.code(404).send({ error: "not_found" });','return reply.code(404).send({ error: "not_found", extra: true });'),
"metadata":(identity,'identity: claims.identity, name: claims.name, ttl:', 'identity: claims.identity, name: claims.name, metadata: "unexpected", ttl:'),
"noend":(src+"delivery.ts",'const frame = JSON.stringify(ServerEvent.parse({','if (body.type === "call.ended") return;\n    const frame = JSON.stringify(ServerEvent.parse({'),
}
failed=[]
for case in sys.argv[1:] or cases:
    dest=root.parents[1]/("probe-"+case)
    dest.mkdir()
    for sub in ("scripts","services/backend"):
        shutil.copytree(root/sub,dest/sub,ignore=shutil.ignore_patterns('node_modules'))
    shutil.copy(root/"package.json",dest)
    (dest/"node_modules").symlink_to(root/"node_modules",target_is_directory=True)
    file,old,new=cases[case]
    f=dest/file
    raw=f.read_text()
    assert raw.count(old)==1, (case, raw.count(old))
    f.write_text(raw.replace(old,new,1))
    proc=subprocess.run(["node","--import","tsx","scripts/e2e-consent-call.ts"],cwd=dest,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    (dest/"result.log").write_text(proc.stdout)
    passed=[line for line in proc.stdout.splitlines() if line.startswith("PASS ")]
    reason=next((line for line in proc.stdout.splitlines() if line.startswith(("AssertionError", "Error:","TypeError"))),"")
    print(case, "exit",proc.returncode,len(passed),"PASS lines", reason, flush=True)
    if proc.returncode==0: failed.append(case)
assert not failed, "Invalid scenarios passed: "+str(failed)
