import os
from pathlib import Path
import subprocess

scratch = Path(__file__).resolve().parent
mobile = scratch.parents[1] / "projects/yaarian/apps/mobile"
panel = mobile / "src/ui/ReportPanel.tsx"
outbox = mobile / "src/viewmodel/safetyOutbox.ts"

faults = [
    ("761-old-snapshot", panel,
     'const afterWords = cleared ? "" : (request.report.text ?? "");',
     'const afterWords = cleared ? "" : latestWords.current.trim();',
     "a late success leaves edited words", 1),
    ("817-old-call-guard", panel,
     'thank && !seen && (request.kind === "report" || blockFailureSeen === undefined)',
     'thank && !seen && blockFailureSeen === undefined',
     "a call report answered", 1),
    ("743-old-fallback-equality", outbox,
     "if (this.drafts.get(person) === done) this.forgetDraft(person);",
     "if (this.draft(person).trim() === request.report.text) this.forgetDraft(person);",
     "preserves another form", 2),
    ("579-lost-open-message-guard", outbox,
     "if (shownMsg !== undefined && request.report.messageId !== undefined && shownMsg !== request.report.messageId) return;",
     "void shownMsg;",
     "579: m1's report is on its way", 1),
    ("743-retained-submission-key", outbox,
     "private unmark(key: string): void {\n    this.submittedDrafts.delete(key);",
     "private unmark(key: string): void {",
     "a superseded refusal drops", 1),
    ("743-retained-session-drafts", outbox,
     "this.scopedDrafts, this.submittedDrafts, this.placeDraft",
     "this.scopedDrafts, this.placeDraft",
     "closing the session clears submitted", 1),
    ("761-duplicate-send", panel,
     'setSentSnapshot(`${request.report.category} ${request.report.messageId} ${afterWords}`);',
     'setSentSnapshot(null);',
     "unchanged words are cleared", 2),
    ("817-call-block-unseen", panel,
     'thank && !seen && (request.kind === "report" || blockFailureSeen === undefined)',
     'thank && !seen',
     "a Block answered after the call form", 1),
    ("818-block-thanks", outbox,
     'if (unseen && request.kind === "report" && this.claimThanks()) this.queueThanks();',
     'if (unseen && this.claimThanks()) this.queueThanks();',
     "an unseen Block leaves", 1),
    ("819-lost-claim", outbox,
     "this.thanksClaimed = previousThanksClaimed;",
     "void previousThanksClaimed;",
     "a nested receipt restores", 1),
]

for name, path, before, after, test, expected in faults:
    original = path.read_text()
    assert original.count(before) == 1, name
    marker = f"F8 MUTANT LOADED {name}"
    mutated = original.replace(before, after)
    suite = "a7nReportAndBlock" if name.startswith("579-") else "f8ReportWords"
    try:
        path.write_text(f'console.info("{marker}");\n' + mutated)
        run = subprocess.run(
            ["../../node_modules/.bin/jest", "--no-cache", "--maxWorkers=4",
             "--runTestsByPath", f"__tests__/{suite}.test.ts", "--testNamePattern", test],
            cwd=mobile, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, env={**os.environ, "FORCE_COLOR": "0"}, check=False,
        )
        (scratch / f"{name}.log").write_text(run.stdout)
        assert run.returncode == 1 and marker in run.stdout, name
        assert f"Tests:       {expected} failed" in run.stdout, name
        assert run.stdout.count("expect(received)") == expected, name
        print(f"{name}: loaded, {expected} assertion failure(s)", flush=True)
    finally:
        path.write_text(original)
