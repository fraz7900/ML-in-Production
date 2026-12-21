"""PR #157 round-2 Opus probes. Run from the worktree root: python3 -I data/r2o-tools/probes.py
Builds git-archive copies under data/r2o/<name>, applies one textual change each, prints the vitest command."""
import subprocess as sp
import sys
from pathlib import Path

root = Path.cwd()
d = root / "data/r2o"
d.mkdir(parents=True, exist_ok=True)
nm = d / "node_modules"
if not nm.exists():
    nm.symlink_to(root / "projects/yaarian/node_modules")
cmds = []


def make(name, rev, edits, file, pattern):
    out = d / name
    if out.exists():
        sys.exit(f"{out} exists")
    out.mkdir()
    tree = sp.check_output(["git", "archive", rev, "projects/yaarian/services/backend", "projects/yaarian/tsconfig.base.json"])
    sp.run(["tar", "-x", "--strip-components=2", "-C", out], input=tree, check=True)
    for rel, original, changed in edits:
        target = out / "services/backend/src" / rel
        src = target.read_text()
        assert src.count(original) == 1, (name, rel, src.count(original))
        target.write_text(src.replace(original, changed))
    cmds.append(f"{name}\t(cd {out}/services/backend && YAARIAN_DB_TESTS=1 {nm}/.bin/vitest run src/{file} -t '{pattern}')")


SECOND = "  const second = await open();"
DUP = SECOND + '''
  const original = pool.query.bind(pool);
  Object.defineProperty(pool, "query", { configurable: true, value: new Proxy(original, {
    apply(target, self, args) {
      if (typeof args[0] === "string" && args[0].startsWith("SELECT block FROM public.suite_lock_block WHERE schema_name") && args[1][0] === second.redisPrefix) {
        args[0] += " UNION ALL SELECT (block % 2146) + 1 AS block FROM public.suite_lock_block WHERE schema_name = $1";
      }
      return Reflect.apply(target, self, args);
    }
  }) });'''
RACE = '''  const competitor = await open();
  await pool.query(`SELECT setval($1::regclass, (SELECT last_value FROM ${sequence}), false)`, [sequence]);
  const second = await open();
  const holders = await pool.query("SELECT block FROM public.suite_lock_block WHERE schema_name = $1", [competitor.redisPrefix]);
  console.log("live competitor held", holders.rows);
  await close(competitor);'''
SKIP = '''  await pool.query("SELECT nextval($1::regclass)", [sequence]);
  const second = await open();'''
REL = ("test-db.test.ts", "releases a block")

for rev in ["b9df518", "437ef6f"]:
    tag = "r1" if rev == "b9df518" else "head"
    make(f"{tag}-duplicate", rev, [("test-db.test.ts", SECOND, DUP)], *REL)
    make(f"{tag}-race", rev, [("test-db.test.ts", SECOND, RACE)], *REL)
make("head-skip", "437ef6f", [("test-db.test.ts", SECOND, SKIP)], *REL)
# First owner duplicate (the brief asked for exact-one per owner).
make("head-dup-first", "437ef6f", [("test-db.test.ts", "  const firstLease = await leasesFor(first);",
     '  const firstLease = [...await leasesFor(first), { block: 0 }];')], *REL)
# Allocator mutations in test-db.ts (the production-side test helper).
make("alloc-skip-free", "437ef6f", [("test-db.ts", "      if (owner_exists) continue;",
     "      if (owner_exists || attempt === 0) continue;")], *REL)
make("alloc-lose-claim", "437ef6f", [("test-db.ts",
     '"INSERT INTO public.suite_lock_block (block, schema_name) VALUES ($1, $2) ON CONFLICT (block) DO NOTHING",',
     '`INSERT INTO public.suite_lock_block (block, schema_name) SELECT $1::int, $2::text WHERE ${attempt > 0} ON CONFLICT (block) DO NOTHING`,')], *REL)

# F-T-029-1603/1621: null job, throwing job, stale stamp, job never writes announced.
for label, body in [("noop", "return;"), ("error", 'throw Error("fixture");')]:
    for rev in ["b9df518", "437ef6f"]:
        tag = "r1" if rev == "b9df518" else "head"
        make(f"{tag}-{label}", rev, [("consent-notice.test.ts", "import { randomUUID }", '''import { vi } from "vitest";
vi.mock("./consent/notice.js",async importOriginal => ({
  ...await importOriginal<typeof import("./consent/notice.js")>(),
  runNoticeJob: async () => { ''' + body + ''' },
}));
import { randomUUID }''')], "consent-notice.test.ts", "P-deadlock")
make("head-stale", "437ef6f", [("consent-notice.test.ts", "    expect(rows[0]!.mutual,",
     '    await suite.pool.query("UPDATE pair_notice SET announced_a = 0 WHERE friendship_id = $1",[f.id]);\n    expect(rows[0]!.mutual,')],
     "consent-notice.test.ts", "P-deadlock")
make("head-no-announce", "437ef6f", [("consent/notice.ts", '    await db.query("UPDATE pair_notice SET announced_a',
     '    if (Math.random() > 2) await db.query("UPDATE pair_notice SET announced_a')], "consent-notice.test.ts", "P-deadlock")

# F-T-029-1622: sweep warning mutations.
SW = ("notice-log.test.ts", "sweep failure")
make("sw-control", "437ef6f", [], *SW)
make("sw-no-warn", "437ef6f", [("app.ts", '.catch(() => logging.warnNotice("notice_sweep_failed"))', ".catch(() => undefined)")], *SW)
make("sw-allowlist", "437ef6f", [("logging.ts", '"notice_job_failed", "notice_sweep_failed",', '"notice_job_failed",')], *SW)
make("sw-no-ratelimit", "437ef6f", [("logging.ts", "if (last !== undefined && now - last < NOTICE_WARN_INTERVAL_MS) return;", "")], *SW)
make("sw-wrong-code", "437ef6f", [("app.ts", '.catch(() => logging.warnNotice("notice_sweep_failed"))', '.catch(() => logging.warnNotice("notice_job_failed"))')], *SW)
make("sw-error-log", "437ef6f", [("app.ts", '.catch(() => logging.warnNotice("notice_sweep_failed"))', '.catch(() => logging.logger.error("notice_sweep"))')], *SW)
make("sw-leak", "437ef6f", [("app.ts", '.catch(() => logging.warnNotice("notice_sweep_failed"))', '.catch((e: Error) => { logging.warnNotice("notice_sweep_failed"); logging.logger.warn(e.message); })')], *SW)

(d / "cmds.tsv").write_text("\n".join(cmds) + "\n")
print(len(cmds), "probes")
