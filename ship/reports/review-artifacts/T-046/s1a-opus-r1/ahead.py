"""Read only. Cold folders of the author's real run whose own pull request has another head: is HEAD newer than it?"""

import json
import subprocess

REAL = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-046-s1a-collect/data/real"
RUN = "20261223t114833z"
items = json.load(open(f"{REAL}/class/{RUN}.json"))["items"]
pulls = {one["number"]: one for one in json.load(open(f"{REAL}/facts/{RUN}/prs.json"))}


def count(span):
    done = subprocess.run(
        ["git", "--no-optional-locks", "rev-list", "--count", span], capture_output=True, text=True
    )
    return done.stdout.strip() or done.stderr.strip()[:80]


for item in items:
    if item["class"] != "cold" or any(pulls[n]["headRefOid"] == item["head"] for n in item["prs"]):
        continue
    for number in item["prs"]:
        pull = pulls[number]
        print(
            item["name"], number, pull["state"],
            "HEAD has", count(f"{pull['headRefOid']}..{item['head']}"), "commits more, and",
            count(f"{item['head']}..{pull['headRefOid']}"), "fewer than the pull request",
        )
