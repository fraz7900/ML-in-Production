"""Replay the matrix aggregation case from https://github.com/orgs/community/discussions/211624.

The hosted cancellation and successful downstream gate are visible at
https://github.com/stats-forge/github-stats-forge/actions/runs/40772040230/job/123111500313
https://github.com/stats-forge/github-stats-forge/actions/runs/40772040230/job/123118731985
This models the reported aggregate, not runner scheduling. Run from repo root under flock.
"""
import os
import subprocess
import yaml

jobs = yaml.safe_load(open(".github/workflows/yaarian.yml"))["jobs"]
gate = jobs["yaarian"]
step = gate["steps"][0]
assert gate["needs"] == ["static", "backend", "e2e"]
assert step["env"]["RESULTS"] == "${{ join(needs.*.result, ',') }}"

def check(results):
    return subprocess.run(["bash", "-e", "-c", step["run"]],
                          env={**os.environ, "RESULTS": results}).returncode

assert check("success,success,success") == 0
for value in ("failure", "cancelled", "skipped", "timed_out", "", "unknown", "SUCCESS", "success\n"):
    exits = []
    for i in range(3):
        parts = ["success"] * 3
        parts[i] = value
        exits.append(check(",".join(parts)))
    print(repr(value), exits)
    assert exits == [1, 1, 1]
for value in ("", "success", "success,success", "success,success,success,success"):
    print(repr(value), check(value))

# A hosted runner never takes one leg. GitHub reports the remaining legs' success
# for the matrix in the cited incident. The gate sees only that aggregate.
legs = {i: "success" for i in jobs["backend"]["strategy"]["matrix"]["shard"]}
legs[2] = "cancelled"
reported = {"static": "success", "backend": "success", "e2e": "success"}
rc = check(",".join(reported[name] for name in gate["needs"]))
print("actual legs in fixture", legs, "reported needs", reported, "gate exit", rc)
assert rc != 0, "no independent evidence that backend (2) finished"
