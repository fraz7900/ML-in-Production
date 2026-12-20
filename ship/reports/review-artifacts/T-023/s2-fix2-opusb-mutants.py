# Fix-pass-2 mutation check (opusb): applies one textual mutant at a time to the HEAD copy in data/opusb/head/mobile/src,
# runs the named test files through data/opusb/jest.config.js (OPUSB_TREE=head), records killed or survived, restores.
import json, os, subprocess
W = os.path.abspath(os.path.join(os.path.dirname(__file__), "../.."))
SRC = os.path.join(W, "data/opusb/head/mobile/src/session/sessionStore.ts")
MOBILE = os.path.join(W, "projects/yaarian/apps/mobile")
CFG = "../../../../data/opusb/jest.config.js"
COMMITTED = ["s2Fix1Guards", "s2R2Opus", "s2AstraStorage", "sessionStore", "sessionLifecycle"]
MUTANTS = [
  ("no-pin (401)", "      if (this.recordMayRemain) await this.pinOwnerlessRecord();", "", COMMITTED),
  ("unreadable-branch-ownerless (401)", "const owners = stored === undefined ? [] : unique([ending.sessionToken, stored]);", "const owners: string[] = [];", COMMITTED),
  ("load-flag-not-set (401 restart)", "  private async completePendingCleanup(): Promise<void> {\n    this.recordMayRemain = true;", "  private async completePendingCleanup(): Promise<void> {", COMMITTED),
  ("pin-swallows-unreadable (401)", "    if (record === UNREADABLE) throw new Error(\"the cleanup record cannot be read\");", "    if (record === UNREADABLE) return;", COMMITTED),
  ("pin-null-keeps-erase (401)", "serializeCleanup(stored === null ? { ...record, sessionKey: false } : { ...record, owners: [stored] })", "serializeCleanup(stored === null ? record : { ...record, owners: [stored] })", COMMITTED),
  ("unknown-token-keeps-old-owners (301)", "const owners = ending.sessionToken === null ? [] : unique(", "const owners = unique(", COMMITTED),
  ("no-read-retry (303)", "attempt < 2;", "attempt < 1;", COMMITTED),
  ("no-survivor-exclusion (206)", "covered && stored !== survivor?.sessionToken ? [stored]", "covered ? [stored]", COMMITTED),
]
PROBES = ["s2Fix2OpusbProbes"]
def run(tests):
    proc = subprocess.run(["npx", "jest", "-c", CFG] + tests, cwd=MOBILE, env={**os.environ, "OPUSB_TREE": "head"}, capture_output=True, text=True)
    summary = [l for l in (proc.stdout + proc.stderr).splitlines() if l.startswith("Tests:")]
    return proc.returncode != 0, summary[-1] if summary else "?"
text = open(SRC).read()
for name, old, new, tests in MUTANTS:
    if text.count(old) != 1:
        print(json.dumps({"mutant": name, "applied": False}), flush=True); continue
    open(SRC, "w").write(text.replace(old, new))
    try:
        killed, summary = run(tests)
        pkilled, psummary = run(PROBES)
        print(json.dumps({"mutant": name, "killed_by_committed": killed, "committed": summary, "killed_by_probes": pkilled, "probes": psummary}), flush=True)
    finally:
        open(SRC, "w").write(text)
