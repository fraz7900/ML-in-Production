"""The S4a reviewer's leak copies, applied one at a time to the sources and always put back."""

import subprocess
from pathlib import Path

ROOT = Path("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/services/backend")
MAP = "  return new Map(result.rows.map((row) => [row.id, row]));"
GRAB = ("src/db.ts", MAP, "  (globalThis as any).rows = result.rows;\n" + MAP)
ROWS = "(globalThis as any).rows"
LIST = "listResponse(Friendship, rows.map((row) => ({ ...row, since: row.since.toISOString() })))"
STD = "await push.standard(account, StandardPushPayload.parse(payload), signal, canSend);"
PARSED = "StandardPushPayload.parse(payload)"
V2 = "return v2 ? offerFor(facts.friendship, me, state) : state;"


def friends(extra: str) -> tuple[str, str, str]:
    return ("src/friends.ts", f"return {LIST};", f"return {{ ...{LIST}, {extra} }};")


MUTANTS = {
    "leak_v2_route": [GRAB, ("src/consent/routes.ts", V2, f"return v2 ? {{ ...offerFor(facts.friendship, me, state), x: {ROWS} }} : state;")],
    "leak_push_accepted": [GRAB, ("src/delivery.ts", STD, STD.replace(
        PARSED, f'(payload.kind === "friend.request.accepted" ? {{ ...payload, x: {ROWS} }} : payload) as any'))],
    "leak_ms_unnamed": [GRAB, friends(f"x: {ROWS}.map((r: any) => Object.values(r).filter((v) => v instanceof Date).map(Number))")],
    "leak_base64": [GRAB, friends(f'x: Buffer.from(JSON.stringify({ROWS})).toString("base64url")')],
}

for name, edits in MUTANTS.items():
    originals = {path: (ROOT / path).read_text() for path, _, _ in edits}
    try:
        for path, old, new in edits:
            text = (ROOT / path).read_text()
            assert text.count(old) == 1, (name, path, text.count(old))
            (ROOT / path).write_text(text.replace(old, new))
        result = subprocess.run(
            ["npx", "vitest", "run", "src/account-created-at-privacy.test.ts", "--maxWorkers=1"],
            cwd=ROOT, capture_output=True, text=True, timeout=300,
        )
        summary = [line.strip() for line in (result.stdout + result.stderr).splitlines() if line.strip().startswith(("Tests ", "AssertionError", "Error:", "❯ src/account"))]
        print(f"{'RED ' if result.returncode else 'SURVIVED '}{name}: {summary}")
    finally:
        for path, text in originals.items():
            (ROOT / path).write_text(text)
