"""Makes one changed copy of the scratch app per mutant and runs the named tests in each."""
import re
import shutil
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/s5d-opus")
BASE = HERE / "apps" / "mobile"
OURS = "__tests__/s5dOpusR1.test.ts"
THEIRS = "__tests__/peerLabel.test.ts"
APP_TESTS = [
    "__tests__/callRefreshWiring.test.ts",
    "__tests__/clientSync.acceptance.test.ts",
    "__tests__/parkedModules.test.ts",
    "__tests__/sessionLifecycle.test.ts",
    "__tests__/handleBookSession.test.ts",
    "__tests__/p2-opus-repro-602.test.ts",
    "__tests__/callLayer.test.ts",
]
APP = "src/SignedInApp.tsx"
LAYER = "src/ui/CallLayer.tsx"
LABEL = "src/viewmodel/peerLabel.ts"

RELOAD = 'if (accepted || event.type === "block.applied") reloadFriends();'
KEEP = "return kept !== null && kept.peerId === peerId ? kept : null;"
SHOWN_NULL = "if (!shown) return null;"

MUTANTS = {
    "fix-key": (APP, "<CallLayer scope={scope}", '<CallLayer key="calls" scope={scope}', [OURS, THEIRS, *APP_TESTS]),
    "resync-in-app": (APP, RELOAD, 'if (accepted || event.type === "block.applied" || event.type === "call.ended" || event.type === "call.declined" || event.type === "call.cancelled") reloadFriends();', [OURS, THEIRS, *APP_TESTS]),
    "resync-effect-in-layer": (LAYER, SHOWN_NULL, 'const over = snapshot?.phase === "ended";\n  useEffect(() => { if (over) void api.listFriends(); }, [over, api]);\n  ' + SHOWN_NULL, [OURS, THEIRS]),
    "key-left-out": (LABEL, KEEP, "return kept;", [OURS, THEIRS]),
    "not-forgotten": (LABEL, "if (!shown || peerId === null) return null;", "if (!shown || peerId === null) return kept;", [OURS, THEIRS]),
    "fallback-wins": (LABEL, KEEP, "return null;", [OURS, THEIRS]),
    "lost-at-end": (LAYER, "found, shown);", 'found, shown && snapshot.phase !== "ended");', [OURS, THEIRS]),
}


def run(name: str) -> str:
    path, old, new, tests = MUTANTS[name]
    copy = HERE / "apps" / f"m-{name}"
    if not copy.exists():
        shutil.copytree(BASE, copy, symlinks=True)
    source = (BASE / path).read_text()
    if source.count(old) != 1:
        return f"== {name}: PATTERN COUNT {source.count(old)}"
    (copy / path).write_text(source.replace(old, new))
    done = subprocess.run(
        ["node", str(HERE / "node_modules/jest/bin/jest.js"), "--config", "jest.config.js", "--maxWorkers=1", *tests],
        cwd=copy, capture_output=True, text=True, timeout=280,
    )
    out = done.stdout + done.stderr
    lines = [line for line in out.splitlines() if re.match(r"^(PASS|FAIL|Tests:|  ● )", line)]
    return "\n".join([f"== {name} (exit {done.returncode})", *dict.fromkeys(lines)])


with ThreadPoolExecutor(2) as pool:
    for result in pool.map(run, MUTANTS):
        print(result, flush=True)
