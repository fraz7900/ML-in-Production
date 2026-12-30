"""Run from the checkout root under the assigned flock. Requires PyYAML and npm."""
import json
import os
import subprocess
import yaml

jobs = yaml.safe_load(open(".github/workflows/yaarian.yml"))["jobs"]
static = jobs["static"]
step = next(s for s in static["steps"] if s.get("name") == "Every workspace with tests is run")
shell = step.get("shell", static["defaults"]["run"].get("shell"))
argv = ["bash", "--noprofile", "--norc", "-eo", "pipefail"] if shell == "bash" else ["bash", "-e"]

def run(cmd, **variables):
    return subprocess.run([*argv, "-c", cmd], cwd="projects/yaarian",
                          env={**os.environ, **variables}, capture_output=True, text=True)

assert run(step["run"]).returncode == 0
known = [{"name": "@yaarian/" + name, "scripts": {"test": "vitest run"}}
         for name in ["backend", "mobile", "shared"]]
for data, expected in [(known, 0), (known + [{"name": "four", "scripts": {"test":"jest"}}], 1),
                       (known[:-1], 1), (known + [{"name":"four"}], 0), ([], 1)]:
    rc = run('npm() { echo "$FIXTURE"; }\n' + step["run"], FIXTURE=json.dumps(data)).returncode
    print("fixture", len(data), "workspaces, exit", rc)
    assert rc == expected
assert run("npm() { return 1; }\n" + step["run"]).returncode != 0
print("empty query output rejected")
query = run("npm query .workspace", NPM_CONFIG_EXPECT_RESULTS="false")
print("real npm query with expect-results=false", query.returncode, "rows", len(json.loads(query.stdout)))
assert query.returncode != 0 and len(json.loads(query.stdout)) == 3
guard = run(step["run"], NPM_CONFIG_EXPECT_RESULTS="false")
print("workflow step exit", guard.returncode)
assert guard.returncode != 0, "workspace guard swallowed the nonzero npm exit"
