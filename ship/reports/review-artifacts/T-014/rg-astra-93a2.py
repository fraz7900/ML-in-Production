"""From repo root at 8b28109 after npm ci and shared build, set TMPDIR to a fresh worktree scratch directory under data and run this file with python3."""
import os, subprocess, shutil, tempfile
from pathlib import Path
root=Path("projects/yaarian").resolve()
backend=root/"services/backend"
scratch=Path(os.environ["TMPDIR"]).resolve()
assert scratch.is_relative_to(Path("data").resolve())
copy=Path(tempfile.mkdtemp(dir=scratch))
shutil.copy2(root/"tsconfig.base.json",copy)
work=copy/"services/backend"
work.mkdir(parents=True)
for d in ["src","migrations","test-fixtures"]:
    shutil.copytree(backend/d,work/d)
for name in ["package.json","tsconfig.json"]:
    shutil.copy2(backend/name,work/name)
(work/"node_modules").symlink_to(root/"node_modules")
route=work/"src/rooms/routes.ts"
suite=work/"src/accept-marker.test.ts"
source=route.read_text()
tests=suite.read_text()
start=source.index('      if (fresh.state === "accepted"')
guard=source[start:source.index('      if (fresh.cleanupPending)',start)]
without=source.replace(guard,"")
def later(anchor):
    assert anchor in without
    return without.replace(anchor,guard+anchor,1)
extra="""
    it("review retry rechecks stored proof after repair", async () => {
      const { s1, callId } = await ringing();
      expect((await accept(s1, callId)).status).toBe(200);
      await media.close(callId, []);
      const open = media.open;
      let changed = false;
      media.open = async (id, nonce) => {
        const result = await open(id, nonce);
        if (id === callId) {
          await db.pool.query("UPDATE calls SET accept_session_digest = NULL WHERE id = $1", [id]);
          changed = true;
        }
        return result;
      };
      try {
        const response = await mint(s1, callId);
        expect(changed).toBe(true);
        expect(response.status).toBe(403);
        expect(response.raw).toBe(JSON.stringify(denied.body));
      } finally { media.open = open; }
    });

    it("review identical denials and zero room work even after loss of consent", async () => {
      const { s1, s2, callId, friendshipId } = await ringing();
      expect((await accept(s1, callId)).status).toBe(200);
      const start = mediaCalls.length;
      const first = await mint(s2, callId);
      await db.pool.query("DELETE FROM consents WHERE friendship_id = $1", [friendshipId]);
      const second = await mint(s2, callId);
      await db.pool.query("UPDATE calls SET accept_session_digest = NULL WHERE id = $1", [callId]);
      const third = await mint(s1, callId);
      for (const r of [first,second,third]) {
        expect(r.status).toBe(403);
        expect(r.raw).toBe(JSON.stringify(denied.body));
        expect({...r.headers,date:null}).toEqual({...first.headers,date:null});
      }
      expect(mediaCalls.length).toBe(start);
      expect((await db.pool.query("SELECT 1 FROM call_participants WHERE call_id = $1", [callId])).rowCount).toBe(0);
    });

    it("review concurrent mints in both orders and with a missing room", async () => {
      for (const swap of [false,true]) {
        const { s1, s2, callId } = await ringing();
        const winner = swap ? s2 : s1;
        expect((await accept(winner, callId)).status).toBe(200);
        for (const repair of [false,true]) {
          if (repair) await media.close(callId, []);
          const before = mediaCalls.length;
          const replies = await Promise.all([mint(s1,callId),mint(s2,callId)]);
          expect(replies[swap ? 1 : 0].status).toBe(200);
          expect(replies[swap ? 0 : 1]).toMatchObject(denied);
          expect(mediaCalls.slice(before)).toEqual(repair ? ["probe","open","probe"] : ["probe"]);
          expect((await db.pool.query("SELECT 1 FROM call_participants WHERE call_id = $1", [callId])).rowCount).toBe(1);
        }
      }
    });
"""
augmented=tests.replace('    it("refuses another session',extra+'    it("refuses another session')
def run(name,code,more=False):
    route.write_text(code)
    suite.write_text(augmented if more else tests)
    p=subprocess.run([root/"node_modules/.bin/vitest","run","src/accept-marker.test.ts","-t","rooms guard","--maxWorkers=1"],cwd=work,env=dict(os.environ,YAARIAN_DB_TESTS="1",NO_COLOR="1"),stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    (work/(name+".log")).write_text(p.stdout)
    print(name,p.returncode,*[s.strip() for s in p.stdout.splitlines() if "Tests  " in s],flush=True)
    assert "Test Files" in p.stdout and "Tests  " in p.stdout
    expected_failure = name in {"removed","legacy","mapping","extraEligibility","extraRetry","extraProbe"}
    assert p.returncode == int(expected_failure)
    if expected_failure:
        assert "AssertionError" in p.stdout
retry=source.replace(guard,guard.replace("if (fresh","if (repair && fresh"))
elig=later("      if (!fresh.room_provisioned_once)")
legacy=source.replace(guard,guard.replace("if (fresh","if (fresh.accept_session_digest && fresh"))
probe=source.replace(guard,guard.replace("throw new HttpError",'{ if (!fresh.accept_session_digest) await services.media.probe(id); throw new HttpError').rstrip()+" }\n")
run("head",source,True)
run("removed",without)
run("legacy",legacy)
run("mapping",later("      await requireTime();\n      const room"))
run("eligibility",elig)
run("retry",retry)
run("unknownProbe",probe)
run("extraEligibility",elig,True)
run("extraRetry",retry,True)
run("extraProbe",probe,True)
