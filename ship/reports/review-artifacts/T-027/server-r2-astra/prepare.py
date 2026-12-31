"""Generate independent test fixtures and module substitutes in this scratch tree only."""
from pathlib import Path
from shutil import copytree, copyfile
import json

here = Path(__file__).resolve().parent
root = Path("projects/yaarian").resolve()
app = root / "services/backend"
dest = here / "projects/yaarian/services/backend"
prior = Path("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-027")
astra = prior / "server-r1-astra"
opus = prior / "server-r1-opus"
dest.mkdir(parents=True, exist_ok=True)
for path, source in [(dest, app), (dest.parents[1], root)]:
    if not (path/"node_modules").exists() and (source/"node_modules").exists():
        (path/"node_modules").symlink_to(source/"node_modules",target_is_directory=True)
for folder in ["src","migrations"]:
    copytree(app/folder,dest/folder,dirs_exist_ok=True)
for name in ["package.json","vitest.config.ts","tsconfig.json"]:
    copyfile(app/name,dest/name)
copyfile(root/"tsconfig.base.json",dest.parents[1]/"tsconfig.base.json")
src = dest/"src"
safety = src/"safety"
erase = safety/"erase"
worlds = (erase/"s7-worlds.test.ts").read_text()

def change(text,old,new):
    assert text.count(old)==1, old
    return text.replace(old,new)

def world_fault(name,path,old,new):
    copy = path.with_name(name+".ts")
    copy.write_text(change(path.read_text(),old,new))
    mock = f'vi.mock("../../{path.relative_to(src).with_suffix(".js")}",()=>import("../../{copy.relative_to(src).with_suffix(".js")}"));\n'
    (erase/f"{name}-s7-worlds.test.ts").write_text(mock+worlds)

world_fault("immediate",src/"calls/routes.ts",' || facts.theirsStatus !== "active"','')
world_fault("late",src/"calls/routes.ts",'theirs.status AS "theirsStatus"',
    """CASE WHEN theirs.closed_at <= t.now - interval '48 hours' THEN 'active' ELSE theirs.status END AS "theirsStatus" """)
world_fault("latechat",src/"friends.ts","a.status AS status_a, b.status AS status_b,",
    """CASE WHEN a.closed_at <= now() - interval '48 hours' THEN 'active' ELSE a.status END AS status_a,
    CASE WHEN b.closed_at <= now() - interval '48 hours' THEN 'active' ELSE b.status END AS status_b,""")
copyfile(astra/"F-T-027-325.test.ts",erase/"drift.test.ts")
copyfile(astra/"F-T-027-327.test.ts",safety/"commit.test.ts")
copyfile(astra/"bare-copy.ts",safety/"bare-copy.ts")
(erase/"bare.test.ts").write_text('import {vi} from "vitest";\nvi.mock("../unfriend.js",()=>import("../bare-copy.js"));\n'+(erase/"last-step.test.ts").read_text())
route = (safety/"unfriend.ts").read_text()
(safety/"body-copy.ts").write_text(change(route,'if (request.body !== undefined) throw new HttpError(400, "invalid_request");',''))
(safety/"nobody.test.ts").write_text('import {vi} from "vitest";\nvi.mock("./unfriend.js",()=>import("./body-copy.js"));\n'+(safety/"unfriend.test.ts").read_text())
races = (safety/"unfriend-races.test.ts").read_text()
race_mock = (astra/"races.py").read_text().split('mock = """')[1].split('"""')[0]
(safety/"lost.test.ts").write_text(race_mock+races)
privacy = (safety/"unfriend-privacy.test.ts").read_text()
before = "    const seen = [await listening(blocked, open), await listening(removed, open)];"
after = "    expect((await w.remove(removed.x, removed.id)).statusCode).toBe(204);"
offer = """
    const reply = await w.app.inject({method:"GET", url:`/v3/friendships/${removed.id}/call-consent`,
      headers: {"consent-writer": randomUUID(), authorization: `Bearer ${removed.y.sessionToken}`}});
    expect(reply.statusCode).toBe(200);
    const {offer} = reply.json();
    expect(offer.friendshipId).toBe(removed.id);
"""
echo = """
    const delivery = w.events.mock.contexts.at(-1);
    await delivery.event([removed.y.accountId], {type:"consent.updated",state:offer},undefined,undefined,offer);
"""
(safety/"echo.test.ts").write_text(change(change(privacy,before,before+offer),after,after+echo))
push = 'replies.push(words(of)(`${reply.statusCode} ${reply.body}`));'
(safety/"swap.test.ts").write_text(change(privacy,push,"""
      if (replies.length === 15 && second) {
        const original = reply.json();
        expect([original.caller,original.callee]).toEqual([x.accountId,y.accountId]);
        replies.push(words(of)(reply.statusCode+" "+JSON.stringify({...original,caller:original.callee,callee:original.caller})));
        continue;
      }
      """+push).replace("async function answers(of: Pair)","async function answers(of: Pair,second=false)").replace("answers(removed)","answers(removed,true)"))
(safety/"trace.test.ts").write_text(change(privacy,"return replies;",'console.log(replies); return replies;'))
for name in ["flaky-insert","probes"]:
    test = (opus/f"{name}.test.ts").read_text().replace("#src/","../")
    if name == "probes":
        test = test[:test.index('  it("P1 ')] + test[test.index('  it("P6 '):test.index('  it("P7 ')] + "});"
    (safety/f"{name}.test.ts").write_text(test)

