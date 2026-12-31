"""A copy of the backend with planted orders of block and removal (F-T-027-466) and a start without Redis (F-T-051-1398).

Run from the worktree root. The copy stands in data/small-review/order/projects/yaarian; its node_modules is a link.

s7-removal   new helper, the removal always first, the counter goes on   -> must be red
s7-block     new helper, the block always first, the counter goes on     -> must be red
s7-oldhelper helper of main, the removal always first, counter goes on   -> green: what 466 was about
s7-trace     new helper as built; prints for each act on an unmarked row what ran, read from the table itself
start-streams the real server without Redis, with stdout and stderr kept apart
"""
from pathlib import Path
from shutil import copytree, ignore_patterns, copyfile
from subprocess import run

BASE = "fc7f8f26a27c23915630532efff8aa3bfe0283a5"
root = Path(__file__).resolve().parent
app = Path("projects/yaarian")
copy = root / "order" / app
skip = ignore_patterns("node_modules", "dist")

copytree(app / "services/backend", copy / "services/backend", ignore=skip, dirs_exist_ok=True)
for name in ["tsconfig.base.json", "package.json"]:
    copyfile(app / name, copy / name)
link = copy / "node_modules"
if not link.is_symlink():
    link.symlink_to((app / "node_modules").resolve())

erase = copy / "services/backend/src/safety/erase"
model = (erase / "s7-model.test.ts").read_text()
new = (erase / "test-s7-world.ts").read_text()
old = run(["git", "show", f"{BASE}:{app}/services/backend/src/safety/erase/test-s7-world.ts"],
          check=True, capture_output=True, text=True).stdout


def swap(text: str, before: str, after: str) -> str:
    assert text.count(before) == 1, before
    return text.replace(before, after)


ORDER = "if (!stillUnmarked || unmarked++ % 2) acts.reverse();"
LOOP = "for (const act of acts) await act();"
helpers = {
    "removal": swap(new, ORDER, "unmarked++; acts.reverse();"),
    "block": swap(new, ORDER, "if (stillUnmarked) unmarked++; else acts.reverse();"),
    "oldhelper": swap(old, "if (removalFirst) acts.reverse();", "acts.reverse();"),
    "trace": swap(new, LOOP, """for (const act of acts) {
      const row = (await eyes.query("SELECT removed_at FROM friendships WHERE id = $1", [f])).rows[0];
      const kind = act.toString().includes('ran("block")') ? "block" : "removal";
      if (row?.removed_at === null) console.log(`TRACE seed=${seed} ${name(me)}->${name(other)} unmarked row met by: ${kind}`);
      await act();
    }
    console.log(`TRACE seed=${seed} noted so far: ${[...sent].filter((one) => one.startsWith("unmarked")).join(", ")}`);"""),
}
for name, text in helpers.items():
    (erase / f"test-s7-world-{name}.ts").write_text(text)
    (erase / f"s7-{name}.test.ts").write_text(swap(model, "./test-s7-world.js", f"./test-s7-world-{name}.js"))

(copy / "services/backend/src/start-streams.test.ts").write_text('''import { spawn } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("the streams of a start (F-T-051-1398)", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { suite = await isolatedDatabase(); });
  afterAll(async () => { await suite.close(); });
  async function start(more: NodeJS.ProcessEnv) {
    const env = { ...process.env, DEPLOY_ENV: "development", DATABASE_URL: suite.config.DATABASE_URL,
      REDIS_URL: suite.config.REDIS_URL, PORT: "0", ...more };
    const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { env });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => { out += String(chunk); if (out.includes("commit")) child.kill("SIGTERM"); });
    child.stderr.on("data", (chunk) => { err += String(chunk); });
    const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
    return { code, out, err };
  }
  it.each([
    ["no Redis", { REDIS_URL: "redis://127.0.0.1:1" }],
    ["no Postgres", { DATABASE_URL: "postgresql://nobody:x@127.0.0.1:1/none" }],
    ["a wrong setting", { FILES: "on" }],
    ["no DEPLOY_ENV", { DEPLOY_ENV: undefined }],
    ["a good start", {}],
  ])("%s", async (title, more) => {
    const seen = await start(more);
    console.log(`STREAMS ${title}: ${JSON.stringify(seen)}`);
    expect(seen.err.trim().split("\\n").length).toBeLessThan(2);
  }, 60_000);
});
''')
print("\n".join(sorted(p.name for p in erase.glob("s7-*.test.ts"))))
