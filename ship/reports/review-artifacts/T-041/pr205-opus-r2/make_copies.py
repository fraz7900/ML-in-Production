"""Run from the worktree root. One backend copy per broken line under data/s205b/services/m-<name>."""
import pathlib, shutil
ROOT = pathlib.Path("data/s205b/services"); SOURCE = pathlib.Path("projects/yaarian/services/backend")
SQL, ROUTES, SCAN = "migrations/027_one_live_call.sql", "src/calls/routes.ts", "src/lock-sites.ts"
M = {
 "clean": (SQL, "LOCK TABLE", "LOCK TABLE"),
 "no-constraint": (SQL, "WHERE (state IN ('ringing','accepted'));", "WHERE (state = 'never');"),
 "no-accepted": (SQL, "WHERE (state IN ('ringing','accepted'));", "WHERE (state IN ('ringing'));"),
 "no-ringing": (SQL, "WHERE (state IN ('ringing','accepted'));", "WHERE (state IN ('accepted'));"),
 "404-no-table-lock": (SQL, "LOCK TABLE calls IN ACCESS EXCLUSIVE MODE;", ""),
 "404-do-nothing": (SQL, "DO UPDATE SET retry_at = clock_timestamp(), stale_sid = NULL", "DO NOTHING"),
 "404-not-due": (SQL, "DO UPDATE SET retry_at = clock_timestamp(), stale_sid = NULL", "DO UPDATE SET stale_sid = NULL"),
 "404-id-no-upper": (SQL, "'^call_[A-Za-z0-9_-]{22,64}$'", "'^call_[A-Za-z0-9_-]{22,}$'"),
 "382-no-sid-shape": (SQL, "room_sid ~ '^RM_[A-Za-z0-9_-]{1,253}$'", "true"),
 "382-no-nonce-shape": (SQL, "room_nonce ~ '^room_[A-Za-z0-9_-]{22,64}$'", "true"),
 "403-no-theirs": (ROUTES, "  if (facts.theirsBusy) throw new HttpError(409, \"receiving_off\", true);\n", ""),
 "no-mine": (ROUTES, "  if (facts.mineBusy) throw new HttpError(409, \"conflict\", true);\n", ""),
 "reread-conflict": (ROUTES, 'mineBusy ? "conflict" : "receiving_off", true', '"conflict", true'),
 "reread-off": (ROUTES, 'mineBusy ? "conflict" : "receiving_off", true', '"receiving_off", true'),
 "405-alias": (SCAN, r"(?:\s+(?:AS\s+)?(?!SET\b)\w+)?\s+SET\b/i;", r"\s+SET\b/i;"),
 "405-returning": (SCAN, r"text.split(/\bRETURNING\b/i)[0]!.split", "text.split"),
 "405-comments": (SCAN, "const norm = stripSqlComments(text)", "const norm = (text)"),
 "406-whole": (SCAN, r"const setPart = norm.split(/\bWHERE\b/i)[0]!.split(/\bRETURNING\b/i)[0]!;", "const setPart = norm;"),
}
for name, (file, old, new) in M.items():
    t = ROOT / f"m-{name}"
    shutil.copytree(SOURCE, t, dirs_exist_ok=True, ignore=shutil.ignore_patterns("*.test.ts", "node_modules", "dist"))
    text = (t / file).read_text()
    assert text.count(old) == 1, (name, text.count(old))
    (t / file).write_text(text.replace(old, new))
    for x in ["lock-sites.one-live-call.test.ts"] if file == SCAN else ["one-live-call.test.ts"]:
        shutil.copy(SOURCE / "src" / x, t / "src" / x)
print(len(M))
