from pathlib import Path
import subprocess

scratch = Path(__file__).resolve().parent
mobile = scratch.parents[1] / "projects/yaarian/apps/mobile"
panel = mobile / "src/ui/ReportPanel.tsx"
outbox = mobile / "src/viewmodel/safetyOutbox.ts"
f8 = "f8ReportWords"
f8b = "f8bReportWords"

faults = [
    ("830-early-return", outbox,
     "this.submittedDrafts.delete(key);\n    const scopeKey",
     "this.submittedDrafts.delete(key);\n    if (draft === undefined) return;\n    const scopeKey",
     [f8b], "830:|R3 |R4b ", 11),
    ("831-no-empty-entry", outbox,
     "(current ?? fallback)?.words.trim() === request.report.text",
     "current?.words.trim() === request.report.text",
     [f8b], "831: inherited report", 2),
    ("743-836-equal-text-fallback", outbox,
     "if (fallback !== undefined && (fallback === draft || (sent && clearScoped && fallback === current))) this.forgetDraft(person);",
     "if (this.draft(person).trim() === request.report.text) this.forgetDraft(person);",
     [f8, f8b], "preserves another form|831: inherited report", 4),
    ("835-close-by-content", outbox,
     "if (report !== undefined) this.forgetDraftOf(report);",
     "if (report !== undefined) this.forgetDraftOf(report, true);",
     [f8b], "R4a ", 4),
    ("579-lost-open-message-guard", outbox,
     "if (shownMsg !== undefined && request.report.messageId !== undefined && shownMsg !== request.report.messageId) return;",
     "void shownMsg;",
     ["a7nReportAndBlock"], "579: m1's report is on its way", 1),
    ("837-failed-writes-after-close", outbox,
     "failed(request: SafetyRequest, error: unknown): void {\n    if (this.closed) return;",
     "failed(request: SafetyRequest, error: unknown): void {",
     [f8b], "837 S1:", 1),
    ("838-I1-inherited-draft-not-noted", outbox,
     "this.scopedDrafts.get(draftKeyOf(request.report)) ?? this.drafts.get(personOf(request))",
     "this.scopedDrafts.get(draftKeyOf(request.report))",
     [f8b], "838 I1:", 1),
    ("838-X1-call-always-unseen", panel,
     'thank && !seen && (request.kind === "report" || blockFailureSeen === undefined)',
     'thank && ((request.kind === "report" && blockFailureSeen !== undefined) || (!seen && blockFailureSeen === undefined))',
     [f8b], "838 X1:", 1),
    ("838-L4-snapshot-omits-words", panel,
     'const afterWords = cleared ? "" : (request.report.text ?? "");',
     'const afterWords = "";',
     [f8b], "838 L4:", 1),
    ("761-old-snapshot", panel,
     'const afterWords = cleared ? "" : (request.report.text ?? "");',
     'const afterWords = cleared ? "" : latestWords.current.trim();',
     [f8], "a late success leaves edited words", 1),
    ("817-old-call-guard", panel,
     'thank && !seen && (request.kind === "report" || blockFailureSeen === undefined)',
     'thank && !seen && blockFailureSeen === undefined',
     [f8], "a call report answered", 1),
    ("743-retained-submission-key", outbox,
     "private unmark(key: string): void {\n    this.submittedDrafts.delete(key);",
     "private unmark(key: string): void {",
     [f8], "a superseded refusal drops", 1),
    ("743-retained-session-drafts", outbox,
     "this.scopedDrafts, this.submittedDrafts, this.placeDraft",
     "this.scopedDrafts, this.placeDraft",
     [f8], "closing the session clears submitted", 1),
    ("761-duplicate-send", panel,
     'setSentSnapshot(`${request.report.category} ${request.report.messageId} ${afterWords}`);',
     'setSentSnapshot(null);',
     [f8], "unchanged words are cleared", 2),
    ("817-call-block-unseen", panel,
     'thank && !seen && (request.kind === "report" || blockFailureSeen === undefined)',
     'thank && !seen',
     [f8], "a Block answered after the call form", 1),
    ("818-block-thanks", outbox,
     'if (unseen && request.kind === "report" && this.claimThanks()) this.queueThanks();',
     'if (unseen && this.claimThanks()) this.queueThanks();',
     [f8], "an unseen Block leaves", 1),
    ("819-lost-claim", outbox,
     "this.thanksClaimed = previousThanksClaimed;",
     "void previousThanksClaimed;",
     [f8], "a nested receipt restores", 1),
]

for name, path, before, after, suites, test, expected in faults:
    original = path.read_text()
    assert original.count(before) == 1, name
    marker = f"F8B MUTANT LOADED {name}"
    try:
        path.write_text(f'console.info("{marker}");\n' + original.replace(before, after))
        run = subprocess.run(
            ["../../node_modules/.bin/jest", "--no-cache", "--runInBand", "--colors=false",
             "--runTestsByPath", *[f"__tests__/{suite}.test.ts" for suite in suites], "--testNamePattern", test],
            cwd=mobile, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False,
        )
        (scratch / f"{name}.log").write_text(run.stdout)
        assert run.returncode == 1 and marker in run.stdout, name
        assert f"Tests:       {expected} failed" in run.stdout, name
        assert run.stdout.count("expect(") >= expected, name
        print(f"{name}: loaded, {expected} assertion failure(s)", flush=True)
    finally:
        path.write_text(original)
