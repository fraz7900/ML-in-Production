"""From repo root at 8b28109 after shared build, with existing DB test stack.
Run python3 -B path/to/rg-astra-probes.py. Clean with agent-scratch-clean data/t014-93a.
All source changes are confined to a fresh ignored scratch copy.
"""
import os, shutil, subprocess, tempfile
from pathlib import Path

root = Path.cwd()
scratch = root / "data/t014-93a"
tmp = scratch / "tmp"
tmp.mkdir(parents=True, exist_ok=True)
env = dict(os.environ, TMPDIR=str(tmp), YAARIAN_DB_TESTS="1",
           npm_config_cache=str(scratch/"npm"), UV_CACHE_DIR=str(scratch/"uv"),
           PRE_COMMIT_HOME=str(scratch/"pre"), UV_PROJECT_ENVIRONMENT=str(scratch/"venv"))
src = root / "projects/yaarian"
dest = Path(tempfile.mkdtemp(dir=scratch))
backend = dest / "services/backend"
shutil.copytree(src/"services/backend", backend, ignore=shutil.ignore_patterns("node_modules"))
shutil.copy(src/"tsconfig.base.json", dest)
(dest/"node_modules").symlink_to(src/"node_modules", target_is_directory=True)
route = backend/"src/rooms/routes.ts"
spec = backend/"src/accept-marker.test.ts"
head, tests = route.read_text(), spec.read_text()
start = head.index('      if (fresh.state === "accepted"')
guard = head[start:head.index("      if (fresh.cleanupPending)", start)]
without = head.replace(guard, "")
def before(fragment):
    assert without.count(fragment) == 1
    return without.replace(fragment, guard + fragment)

extra = """
    it("astra retry checks a newly unknown winner", async () => {
      const { s1, callId } = await ringing();
      expect((await accept(s1, callId)).status).toBe(200);
      await media.close(callId, []);
      const open = media.open;
      let repairs = 0;
      media.open = async (id, nonce) => {
        repairs++;
        await db.pool.query("UPDATE calls SET accept_session_digest = NULL WHERE id=$1", [id]);
        return open(id, nonce);
      };
      try {
        const reply = await mint(s1, callId);
        expect(repairs).toBe(1);
        expect(reply.status).toBe(403);
        expect(reply.body).toEqual(denied.body);
      } finally { media.open = open; }
    });

    it("astra ownership precedes eligibility", async () => {
      const { s1, s2, friendshipId, callId } = await ringing();
      expect((await accept(s1, callId)).status).toBe(200);
      await db.pool.query("DELETE FROM consents WHERE friendship_id=$1", [friendshipId]);
      expect(await mint(s2, callId)).toMatchObject(denied);
      const winner = await mint(s1, callId);
      expect(winner.status).toBe(403);
      expect(winner.body).not.toEqual(denied.body);
    });

    it("astra two sessions during and after accept provisioning", async () => {
      for (const reverse of [false,true]) {
        const { s1, s2, caller, callId } = await ringing();
        const [won,lost] = reverse ? [s2,s1] : [s1,s2];
        const open = media.open;
        let pending;
        media.open = async (id,nonce) => {
          pending = await Promise.all([mint(won,id), mint(lost,id)]);
          return open(id,nonce);
        };
        try { expect((await accept(won,callId,{})).status).toBe(200); }
        finally { media.open = open; }
        expect(pending[0].status).toBe(503);
        expect(pending[1]).toMatchObject(denied);
        const [loser,winner,other] = await Promise.all([mint(lost,callId), mint(won,callId),
          mint(await secondSession(caller),callId)]);
        expect(loser).toMatchObject(denied);
        expect(winner.status).toBe(200);
        expect(other.status).toBe(200);
        await db.pool.query("UPDATE calls SET accept_session_digest=NULL WHERE id=$1",[callId]);
        const legacy = await mint(lost,callId);
        for (const res of [pending[1],loser,legacy]) {
          expect(res.raw).toBe(JSON.stringify(denied.body));
          expect({...res.headers, date:null}).toEqual({...loser.headers, date:null});
        }
      }
    });

    it("astra shared token budget", async () => {
      const { s1, s2, callId } = await ringing();
      expect((await accept(s1,callId)).status).toBe(200);
      for (let i=0;i<20;i++) expect(await mint(s2,callId)).toMatchObject(denied);
      expect((await mint(s1,callId)).status).toBe(429);
      expect((await mint(s2,callId)).status).toBe(429);
    });
"""
def run(name, code, probes=False):
    route.write_text(code)
    spec.write_text(tests.replace('  describe("A4 privacy"', '  describe("astra", () => {\n    const denied = {status:403,body:{error:"not_accepted"}};\n'+extra+'  });\n  describe("A4 privacy"') if probes else tests)
    args = [str(src/"node_modules/.bin/vitest"),"run","--maxWorkers=1","src/accept-marker.test.ts"]
    if probes: args.extend(["-t","astra"])
    log = dest/(name+".log")
    with log.open("w") as out:
        result = subprocess.run(args, cwd=backend, env=env, stdout=out, stderr=subprocess.STDOUT)
    print(name, result.returncode, *[s.strip() for s in log.read_text().splitlines() if "Tests " in s or "FAIL " in s], flush=True)

retry = head.replace('if (fresh.state === "accepted"', 'if (repair && fresh.state === "accepted"')
late = before("      if (!fresh.room_provisioned_once)")
run("head", head, True)
run("no-guard", without)
run("null-bypass",head.replace('!isAcceptingSession(', 'fresh.accept_session_digest !== null && !isAcceptingSession('))
run("after-map",before("      await requireTime();\n      const room"))
run("after-eligibility",late)
run("first-attempt-only",retry)
run("late-probe", late, True)
run("retry-probe", retry, True)
