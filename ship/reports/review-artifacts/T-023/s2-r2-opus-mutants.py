# Round-2 mutation check: applies one textual mutant at a time to the HEAD copy in data/r2opus/head/mobile/src,
# runs the named test files there through jest.base.config.js (R2_TREE=head), records pass/fail, restores the file.
import json, os, subprocess
W = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../.."))
SRC = os.path.join(W, "data/r2opus/head/mobile/src")
MOBILE = os.path.join(W, "projects/yaarian/apps/mobile")
CFG = "../../../../data/r2opus/jest.base.config.js"
MUTANTS = [
  ("load-no-open (202)", "session/authController.ts", "      this.hooks.opened(session);\n      this.saveGeneration += 1;\n      this.update({ state: { kind: \"signedIn\", session }, saveStatus: \"saved\" });", "      this.saveGeneration += 1;\n      this.update({ state: { kind: \"signedIn\", session }, saveStatus: \"saved\" });", ["s2Fix1Guards"]),
  ("finish-takes-intents (205)", "sync/resource.ts", "if (this.detached || this.closed || this.finishing !== null || this.confirmed === null) return;", "if (this.detached || this.closed || this.confirmed === null) return;", ["s2Fix1Guards"]),
  ("finish-takes-hints (205)", "sync/resource.ts", "    if (this.closed || this.finishing !== null) return;\n    if (this.detached && this.inFlight", "    if (this.closed) return;\n    if (this.detached && this.inFlight", ["s2Fix1Guards"]),
  ("late-read-applied (205)", "sync/resource.ts", "    if (this.closed) return;\n    this.reading -= 1;", "    this.reading -= 1;", ["s2Fix1Guards"]),
  ("no-survivor-exclusion (206)", "session/sessionStore.ts", "covered && stored !== survivor?.sessionToken ? [stored]", "covered ? [stored]", ["s2Fix1Guards"]),
  ("survivor-quiet-listed (206)", "session/sessionStore.ts", ".filter((id) => id !== survivor?.accountId)", "", ["s2Fix1Guards"]),
  ("401-no-close (201/307)", "sync/sessionScope.ts", "      scope?.close();\n      options.onRejected(token);", "      options.onRejected(token);", ["s2AstraGuards"]),
  ("emit-during-finish (304)", "sync/resource.ts", "if (this.detached || this.finishing !== null) return; // nothing", "if (this.detached) return; // nothing", ["s2AstraScope"]),
  ("cached-snapshot (305)", "viewmodel/consentSync.ts", "    if (latest !== this.source) {", "    if (false) {", ["s2AstraScope", "s2AstraUi"]),
  ("no-view-count (306)", "viewmodel/consentSync.ts", "    if (this.views === 0) this.resource.detach();", "    this.resource.detach();", ["s2AstraScope", "s2AstraUi"]),
  ("unknown-token-keeps-old-owners (301)", "session/sessionStore.ts", "const owners = ending.sessionToken === null ? [] : unique(", "const owners = unique(", ["s2AstraStorage"]),
  ("no-read-retry (303)", "session/sessionStore.ts", "attempt < 2;", "attempt < 1;", ["s2AstraStorage"]),
  ("onClose-not-releasing (309)", "sync/sessionScope.ts", "if (this.scope === opened) this.scope = null;", "", ["s2AstraGuards"]),
]
for name, rel, old, new, tests in MUTANTS:
    path = os.path.join(SRC, rel)
    text = open(path).read()
    if text.count(old) != 1:
        print(json.dumps({"mutant": name, "applied": False}), flush=True); continue
    open(path, "w").write(text.replace(old, new))
    try:
        proc = subprocess.run(["npx", "jest", "-c", CFG] + tests, cwd=MOBILE, env={**os.environ, "R2_TREE": "head"}, capture_output=True, text=True)
        summary = [l for l in (proc.stdout + proc.stderr).splitlines() if l.startswith("Tests:")]
        print(json.dumps({"mutant": name, "killed": proc.returncode != 0, "summary": summary[-1] if summary else "?"}), flush=True)
    finally:
        open(path, "w").write(text)
