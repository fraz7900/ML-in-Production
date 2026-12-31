"""From the worktree root, build independent scratch variants for reviewer A."""
from pathlib import Path
from shutil import copytree, copy2

root = Path(__file__).resolve().parent
app = Path("projects/yaarian")
backend = app / "services/backend"
scratch = root / backend
scratch.mkdir(parents=True, exist_ok=True)
for path in [app/"package.json", app/"tsconfig.base.json", backend/"package.json", backend/"tsconfig.json"]:
    copy2(path, root / path)
for name in ["src", "migrations"]:
    copytree(backend/name, scratch/name)
for path in [app/"node_modules", backend/"node_modules"]:
    if path.exists():
        (root/path).symlink_to(path.resolve(), target_is_directory=True)
for path in backend.glob("vitest.config.*"):
    copy2(path, scratch/path.name)

def change(source, old, new):
    assert source.count(old) == 1, old
    return source.replace(old, new)

erase = scratch/"src/safety/erase"
world = (erase/"test-s7-world.ts").read_text()
model = (erase/"s7-model.test.ts").read_text()
for name, reverse in [("block", "false"), ("removal", "true")]:
    mutant = change(world, 'if (!stillUnmarked || unmarked++ % 2) acts.reverse();',
                    'if (stillUnmarked) unmarked++ % 2;\n    if (!stillUnmarked || '+reverse+') acts.reverse();')
    (erase/f"world-{name}.ts").write_text(mutant)
    (erase/f"constant-{name}.test.ts").write_text(change(model,"./test-s7-world.js",f"./world-{name}.js"))

script = app/"infra/server/yaarian.sh"
test = app/"scripts/server-command.test.ts"
for name in ["control", "judge", "script", "status"]:
    base = root/name
    (base/script).parent.mkdir(parents=True)
    (base/test).parent.mkdir(parents=True)
    copy2(app/"package.json", base/app/"package.json")
    shell = script.read_text()
    suite = test.read_text()
    if name == "judge":
        suite = change(suite, '!/^[0-9a-f]{7,40}$/.test(s.images[x].commit)', '!s.images[x].commit')
    if name == "script":
        shell = change(shell, '[[ ${revision[$1]} =~ ^[0-9a-f]{7,40}$ ]]', '[[ -n ${revision[$1]} ]]')
    if name == "status":
        suite += """
it("night shift", async () => {
  const at = world({has:"a b n", started:"a b n", db:"n", runs:"a", live:"b"});
  const {out} = await at.run("status");
  console.log(out);
  assert.match(out, /^server: a /m);
  assert.match(out, /^chosen: b /m);
  for (const tag of ["a","b"]) assert.ok(out.includes(tag+": refused: migration_no_back"));
});
"""
    (base/script).write_text(shell)
    (base/test).write_text(suite)
