"""T-014 Backend A at 58b9203. Run with Python 3 at the worktree root after npm ci
and build:shared, with loopback stack available. Uses a fresh ignored scratch directory.
Clean after review with agent-scratch-clean data/t014-91a.
"""
import os
from pathlib import Path
import subprocess
import tarfile
from io import BytesIO

root = Path.cwd()
s = root / "data/t014-91a"
scratch = s / "reproduction"
scratch.mkdir(parents=True)
(s / "tmp").mkdir(exist_ok=True)
os.environ.update(TMPDIR=str(s/"tmp"), npm_config_cache=str(s/"npm"), UV_CACHE_DIR=str(s/"uv"),
                  PRE_COMMIT_HOME=str(s/"pre"), YAARIAN_DB_TESTS="1")
(scratch / "node_modules").symlink_to(root/"projects/yaarian/node_modules",target_is_directory=True)
(s / "tsconfig.base.json").write_bytes((root/"projects/yaarian/tsconfig.base.json").read_bytes())
for ref in ["58b9203", "9fc96af"]:
    dest = scratch / ref
    data = subprocess.check_output(["git","archive",ref+":projects/yaarian/services/backend"])
    with tarfile.open(fileobj=BytesIO(data)) as archive:
        archive.extractall(dest,filter="data")
    def test(name, *args):
        result = subprocess.run(["../node_modules/.bin/vitest","run","src/"+name+".test.ts",
                                 "--maxWorkers=1",*args],cwd=dest)
        print(ref,name,args,"exit",result.returncode,flush=True)
    def write_probe(body):
        (dest/"src/probe.test.ts").write_text(setup + body + "\n});\n")
    if ref == "58b9203":
        setup = (dest/"src/accept-marker.test.ts").read_text().split('  describe("storage"')[0]
        # F-T-014-511. Existing suite stays green with eight digest characters in a caller field.
        f=dest/"src/calls/accept-session.ts"
        original=f.read_text()
        assert original.count("...call, acceptedByThisSession")==1
        try:
            f.write_text(original.replace("...call, acceptedByThisSession",
                "...call, ...(row.caller === session.accountId && row.accept_session_digest ? { id: call.id + row.accept_session_digest.slice(0,8) } : {}), acceptedByThisSession"))
            test("accept-marker")
            write_probe("""
  it("caller gets the original ID", async () => {
    const {caller,s1,callId}=await ringing();
    expect((await accept(s1,callId)).status).toBe(200);
    expect((await getCall(caller,callId)).body.id===callId).toBe(true);
  });
""")
            test("probe") # fails only on the mutant
        finally:
            f.write_text(original)
        test("probe")
        write_probe("""
  it("recovers after a committed accept, failed room transaction and full queue",async()=>{
    const {caller,s1,s2,callId}=await ringing();
    const events=await watch(caller);
    expect((await getCall(caller,callId)).body.state).toBe("ringing");
    await db.pool.query("create function fail_reserve() returns trigger language plpgsql as $$ begin raise exception 'test failure'; end; $$; create trigger fail_once before insert on room_provisioning for each row execute function fail_reserve()");
    expect((await accept(s1,callId)).status).toBe(500);
    expect(marker(await getCall(s1,callId))).toBe(true);
    expect(marker(await getCall(s2,callId))).toBe(false);
    expect(marker(await getCall(caller,callId))).toBe(false);
    const d=await digestOf(callId);
    const before=mediaCalls.length;
    expect((await accept(s2,callId)).status).toBe(409);
    expect(mediaCalls.length).toBe(before);
    await db.pool.query("alter table room_provisioning disable trigger fail_once");
    const {change,Delivery}=await import("./delivery.js");
    const {reconcileAcceptedCalls}=await import("./calls/routes.js");
    let resume;
    const gate=new Promise<void>(r=>resume=r);
    try{
      await change(db.pool,async(_,deliver)=>deliver(Array(256).fill(caller.accountId),()=>gate));
      await reconcileAcceptedCalls({...db,media,delivery:new Delivery(undefined)});
      expect(logLines.filter(l=>l.includes("delivery_dropped")).length).toBeGreaterThanOrEqual(2);
    }finally{resume()}
    expect((await getCall(caller,callId)).body).toMatchObject({state:"accepted",acceptedByThisSession:false});
    expect(marker(await getCall(s1,callId))).toBe(true);
    expect(await digestOf(callId)).toBe(d);
    expect((await accept(s1,callId)).status).toBe(200);
    expect(mediaCalls.slice(before)).toEqual(["open"]);
    expect(events.some(x=>x.type==="call.accepted")).toBe(false);
    for (const secret of [d, s1.sessionToken,s2.sessionToken,sha256(s1.sessionToken),sha256(s2.sessionToken),"acceptedByThisSession"])
      expect(logLines.join("")).not.toContain(secret);
  });
""")
        test("probe") # additional post-commit recovery coverage
    # F-T-014-512. Both base and head return conflict but roll back duration expiry.
    probe="""
  it("commits duration expiry before returning conflict", async () => {
    const {s1,s2,callId}=await ringing();
    expect((await accept(s1,callId)).status).toBe(200);
    await db.pool.query("UPDATE calls SET accepted_at=now()-interval '3 days' WHERE id=$1",[callId]);
    expect((await accept(s2,callId)).status).toBe(409);
    const row=(await db.pool.query("SELECT state,accept_session_digest IS NULL AS cleared FROM calls WHERE id=$1",[callId])).rows[0];
    expect(row).toEqual({state:"ended",cleared:true});
  });
"""
    if ref=="9fc96af":
        probe=probe.replace(",accept_session_digest IS NULL AS cleared","").replace(",cleared:true","")
    write_probe(probe)
    test("probe") # fails on both
