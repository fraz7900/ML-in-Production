"""Reviewer O: builds my test files from the harness of unfriend.test.ts, my cases and review A's earlier reproductions."""
from pathlib import Path

SCRATCH = Path(__file__).resolve().parent
TESTS = SCRATCH.parents[1] / "projects/yaarian/apps/mobile/__tests__"
ASTRA = Path("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-027/small-points-r1-astra/chat.ts")

source = (TESTS / "unfriend.test.ts").read_text()
harness = source.split('describe("the question"')[0]
assert harness != source
mine = harness.replace("import { removalsOf } from", "import { removalsOf, subscribeRemovals } from")
assert mine != harness
helpers = source[source.index("  // Round 2 of the review.\n"):source.index('  it("368: a chat opened again starts as over')]
shared = (
    "const HISTORY = `GET /v1/friendships/${FRIENDSHIP}/messages`;\n"
    'const failed = () => jsonResponse({ error: "internal" }, 503);\n'
    "const ok = () => new Response(null, { status: 204 });\n"
)
(TESTS / "zz-older-o.test.ts").write_text(mine + (SCRATCH / "cases.ts").read_text())
(TESTS / "zz-older-astra.test.ts").write_text(harness + shared + 'describe("Astra", () => {\n' + helpers + ASTRA.read_text() + "});\n")
print("composed")
