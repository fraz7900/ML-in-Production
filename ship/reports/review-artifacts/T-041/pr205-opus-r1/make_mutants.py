"""Make one backend copy per broken line under data/s205/services/m-<name>. Run from the worktree root."""
import pathlib
import shutil

ROOT = pathlib.Path("data/s205/services")
SOURCE = pathlib.Path("projects/yaarian/services/backend")
SQL = "migrations/027_one_live_call.sql"
ROUTES = "src/calls/routes.ts"
SCAN = "src/lock-sites.ts"
PAIR = "AND NOT (lc.kind = 'friend' AND ((lc.caller = mine.id"
MUTANTS = {
    "no-accepted": (SQL, "WHERE (state IN ('ringing','accepted'));", "WHERE (state IN ('ringing'));"),
    "no-ringing": (SQL, "WHERE (state IN ('ringing','accepted'));", "WHERE (state IN ('accepted'));"),
    "no-callee": (SQL, "int8range(hashtextextended(callee, 0), hashtextextended(callee, 0), '[]'))", "int8range(hashtextextended(caller, 0), hashtextextended(caller, 0), '[]'))"),
    "loser-no-cleanup": (SQL, "INSERT INTO room_cleanup (call_id) VALUES (c.id)", "INSERT INTO room_cleanup (call_id) SELECT c.id WHERE false"),
    "loser-cleanup-not-due": (SQL, "DO UPDATE SET retry_at = clock_timestamp(), stale_sid = NULL", "DO NOTHING"),
    "loser-any-order": (SQL, "(state = 'accepted') DESC, ", ""),
    "loser-newest": (SQL, "COALESCE(accepted_at, created_at) DESC", "COALESCE(accepted_at, created_at) ASC"),
    "loser-no-cause": (SQL, "end_kind = CASE c.state WHEN 'accepted' THEN 'legacy' END", "end_kind = CASE c.state WHEN 'accepted' THEN 'lost' END"),
    "no-table-lock": (SQL, "LOCK TABLE calls IN ACCESS EXCLUSIVE MODE;", ""),
    "shape-id-loose": (SQL, "'^call_[A-Za-z0-9_-]{22,64}$'", "'^call_[A-Za-z0-9_-]{22,}$'"),
    "shape-sid-loose": (SQL, "'^RM_[A-Za-z0-9_-]{1,253}$'", "'^RM_'"),
    "shape-nonce-loose": (SQL, "room_nonce ~ '^room_[A-Za-z0-9_-]{22,64}$'", "room_nonce ~ '^room_'"),
    "mine-not-checked": (ROUTES, "  if (facts.mineBusy) throw new HttpError(409, \"conflict\", true);\n", ""),
    "theirs-not-checked": (ROUTES, "  if (facts.theirsBusy) throw new HttpError(409, \"receiving_off\", true);\n", ""),
    "theirs-conflict": (ROUTES, "if (facts.theirsBusy) throw new HttpError(409, \"receiving_off\"", "if (facts.theirsBusy) throw new HttpError(409, \"conflict\""),
    "theirs-first": (ROUTES, "  if (facts.mineBusy) throw new HttpError(409, \"conflict\", true);\n  if (facts.theirsBusy) throw new HttpError(409, \"receiving_off\", true);\n",
                     "  if (facts.theirsBusy) throw new HttpError(409, \"receiving_off\", true);\n  if (facts.mineBusy) throw new HttpError(409, \"conflict\", true);\n"),
    "busy-before-refusals": (ROUTES, "  if (!eligibility.eligible) throw new HttpError(409, eligibility.reason, true);\n  if (facts.mineBusy)",
                             "  if (facts.theirsBusy) throw new HttpError(409, \"receiving_off\", true);\n  if (!eligibility.eligible) throw new HttpError(409, eligibility.reason, true);\n  if (facts.mineBusy)"),
    "mine-practice-of-pair-ignored": (ROUTES, "mine.id IN (lc.caller, lc.callee)\n        AND NOT (lc.kind = 'friend' AND ", "mine.id IN (lc.caller, lc.callee)\n        AND NOT ("),
    "reread-always-conflict": (ROUTES, "mineBusy ? \"conflict\" : \"receiving_off\", true", "mineBusy ? \"conflict\" : \"conflict\", true"),
    "reread-always-off": (ROUTES, "mineBusy ? \"conflict\" : \"receiving_off\", true", "mineBusy ? \"receiving_off\" : \"receiving_off\", true"),
    "kind-probe": (ROUTES, "WHERE c.kind = 'friend' AND c.state = 'accepted'", "WHERE c.state = 'accepted'"),
    "kind-previous": (ROUTES, "          AND kind = 'friend' AND ((caller = $1", "          AND ((caller = $1"),
    "scan-a-place": (SCAN, "if (segment.file !== \"calls/routes.ts\" || segment.name !== \"POST /V1/CALLS\") {", "if (false) {"),
    "scan-a-conflict": (SCAN, "} else if (!/\\bON\\s+CONFLICT\\s+DO\\s+NOTHING\\b/i.test(norm)) {", "} else if (false) {"),
    "scan-b-place": (SCAN, "if (!segment.file.startsWith(\"calls/\")) {", "if (false) {"),
    "scan-b-where": (SCAN, "} else if (!hasStatePredicate(norm)) {", "} else if (false) {"),
    "scan-b-missing": (SCAN, "if (!seenS3b.has(`${entry.file}:${entry.name}`)) {", "if (false) {"),
}
for name, (file, old, new) in {"clean": (SQL, "LOCK TABLE", "LOCK TABLE"), **MUTANTS}.items():
    target = ROOT / f"m-{name}"
    shutil.copytree(SOURCE, target, dirs_exist_ok=True, ignore=shutil.ignore_patterns("*.test.ts", "node_modules", "dist"))
    text = (target / file).read_text()
    if text.count(old) != 1:
        raise SystemExit(f"{name}: {text.count(old)} matches")
    (target / file).write_text(text.replace(old, new))
    tests = ["lock-sites.one-live-call.test.ts"] if file == SCAN else ["one-live-call.test.ts"]
    if file == SQL or name == "clean":
        tests.append("talk-schema.test.ts")
    for test in tests:
        shutil.copy(SOURCE / "src" / test, target / "src" / test)
print(len(MUTANTS), "mutants")
