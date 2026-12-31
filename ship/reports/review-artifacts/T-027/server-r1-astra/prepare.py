"""Make isolated copies for Vitest. Run from the worktree root."""
from pathlib import Path
from shutil import copytree, copyfile

root = Path("projects/yaarian").resolve()
source = root / "services/backend"
dest = Path(__file__).resolve().parent / "projects/yaarian/services/backend"
dest.mkdir(parents=True, exist_ok=True)
for path in (dest, dest.parents[1]):
    modules = path / "node_modules"
    if not modules.exists():
        modules.symlink_to((source if path == dest else root) / "node_modules", target_is_directory=True)
for folder in ("src", "migrations"):
    copytree(source / folder, dest / folder, dirs_exist_ok=True)
for name in ("package.json", "vitest.config.ts", "tsconfig.json"):
    copyfile(source / name, dest / name)
safety = dest / "src/safety"
route = (safety / "unfriend.ts").read_text()
faults = [
    ("key", "-races", "await lockMembership(db, a, b);", ""),
    ("consents", "", 'await db.query("DELETE FROM consents WHERE friendship_id = $1", [id]);', ""),
    ("event", "-privacy", "const now = await dbNow(db);",
     'deliver([a,b], account => services.delivery.event([account], {type:"block.applied",accountId:me})); const now = await dbNow(db);'),
    ("stranger", "", " AND $2 IN (f.account_a, f.account_b)", ""),
    ("unknown", "", "if (!found || found.removed_at)", 'if (!found) throw new HttpError(404,"not_found"); if (found.removed_at)'),
    ("held", "-races", "ORDER BY id FOR UPDATE", "ORDER BY id FOR UPDATE SKIP LOCKED"),
    ("room", "", "if (!stored) throw error;", "throw error;"),
    ("repeat", "", "if (!found || found.removed_at)", 'if (found?.removed_at) throw new HttpError(404,"not_found"); if (!found)'),
]
for fault, suffix, old, new in faults:
    assert route.count(old) == 1
    (safety / f"{fault}-copy.ts").write_text(route.replace(old,new))
    test = (safety / f"unfriend{suffix}.test.ts").read_text()
    mock = f'import {{ vi }} from "vitest";\nvi.mock("./unfriend.js", () => import("./{fault}-copy.js"));\n'
    (safety / f"fault-{fault}.test.ts").write_text(mock + test)
# A wrong caller/callee order on just the second GET. Keep the status and fields.
test = (safety / "unfriend-privacy.test.ts").read_text()
at = 'replies.push(bare('
assert test.count(at) == 1
test = test.replace(at, '''
      if (replies.length === 13 && second) {
        const original = reply.json();
        expect(original.caller).toBe(x.accountId);
        expect(original.callee).toBe(y.accountId);
        const swapped = {...original, caller: original.callee, callee: original.caller};
        replies.push(bare(reply.statusCode + " " + JSON.stringify(swapped)));
        continue;
      }
      console.log(replies.length, reply.statusCode, Object.keys(reply.body ? reply.json() : {}));
      replies.push(bare(''').replace('callId }: Pair)', 'callId }: Pair, second = false)').replace('await answers(removed)', 'await answers(removed,true)')
(safety / "probe-privacy.test.ts").write_text(test)

