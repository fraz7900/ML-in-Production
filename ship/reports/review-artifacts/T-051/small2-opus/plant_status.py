"""F-T-051-1501: what `status` prints where an old image runs or is chosen and is also `refused: migration_no_back`.

Writes a copy of the test with one more test that only prints. Run from the worktree root.
"""
from pathlib import Path

root = Path(__file__).resolve().parent
app = Path("projects/yaarian")
script = (app / "infra/server/yaarian.sh").read_text()
test = (app / "scripts/server-command.test.ts").read_text()

ANCHOR = "// Promise 6: Docker fails or stays silent at each call in turn; then the same command once more."
assert test.count(ANCHOR) == 1
SHOW = """
describe("SHOW", () => {
  const twice = { "yaarian-backend:again": id("a") };
  const N: Setup = { has: "a b n", live: "n", started: "a n", runs: "n", db: "n" };
  const cases: [string, Setup, object][] = [
    ["new version serves, a and b are old", N, {}],
    ["a runs, n is chosen", { ...N, runs: "a" }, {}],
    ["a is chosen, n runs", { ...N, live: "a" }, {}],
    ["a runs and is chosen", { ...N, live: "a", runs: "a" }, {}],
    ["a runs and is chosen, with two tags", { ...N, live: "a", runs: "a" }, twice],
    ["a is paused, n is chosen", { ...N, runs: undefined, more: { containers: [container("a", { state: "paused" })] } }, {}],
    ["a fails and starts again, n is chosen", { ...N, runs: undefined, more: { containers: [container("a", { state: "restarting" })] } }, {}],
    ["a is stopped, n is chosen", { ...N, runs: undefined, more: { containers: [container("a", { state: "exited" })] } }, {}],
  ];
  for (const [title, setup, tags] of cases) it(`SHOW ${title}`, async () => {
    const state = stateOf(setup);
    Object.assign(state.tags, tags);
    const { code, out } = await world(setup, state).run("status");
    console.log(`=== ${title} (exit ${code})\\n${out}`);
  });
});

"""
base = root / "show-status" / app
(base / "infra/server").mkdir(parents=True, exist_ok=True)
(base / "scripts").mkdir(parents=True, exist_ok=True)
(base / "infra/server/yaarian.sh").write_text(script)
(base / "scripts/server-command.test.ts").write_text(test.replace(ANCHOR, SHOW + ANCHOR))
print("show-status")
