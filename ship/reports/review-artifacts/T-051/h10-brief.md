# T-051 H10: the server lets a new phone in only with an invitation code

For the first test only people with a code from the user may register. The contract is made: `packages/shared/src/access.ts`, first half. Read every sentence; it is the promise.

**Read:** `access.ts`; `auth/replace.ts`, `auth/close-account.ts` and `auth/routes.ts` whole with their tests; `config.ts`; `db.ts`, `lock-sites.ts` and the scan; `http.ts`, `logging.ts` (fixed codes; bodies and headers are not logged); migrations 029 and 035 as models; the README's list of settings.

**Branch:** `agent/T-051-h10-invitations` from `fa3b50b8` (T-052 E2, under review), then a plain merge of `a1255c39` (the contract). `npm run build:shared` first.

1. **Migration `036_invitations.sql`:** one table: the SHA-256 of the code in hex (key, with a check of its form), `created_at`, `expires_at` (not null), `used_at`. No name, no note, no account: the server does not know who got which code. A withdrawn code is one whose `expires_at` is moved to now.
2. **Setting `INVITATION_REQUIRED`** (`true` or `false`): in development and test absent means `false`. **In staging and production it must be said**, else the start stops with a fixed code: a forgotten gate must not be an open one.
3. **The gate in `attempt()`** of `auth/replace.ts`, only when the setting is on and only for a phone without a living account:
   - A phone with a living account goes on exactly as today; its code is not looked at and not used up. Suspended or banned: 403 `suspended` as today.
   - Otherwise the code is claimed in the registration's own transaction, in ONE statement (unused, not expired, by the clock of the database). Nothing claimed, no header, or a malformed one: 403 `invitation_required`, the same reply byte for byte, before anything about the handle is said. A header sent twice counts as malformed.
   - The registration fails afterwards (the handle is taken): everything rolls back and the code is free again.
   - **The same registration sent twice at once** (one phone, one code): the second waits for the first, finds the code used, and must then read the phone once more: it has an account now, so it goes the way of today, not to 403. And when the insert finds that the phone has got an account meanwhile, begin again (`Restart`), so that the code claimed in this round is not used up.
   - Two phones with one code: exactly one gets in.
   - The checks before (form, name filter, rate limits) stay in their order. The wait for a code's row counts in the 5 s of the registration.
4. **Making codes:** one function (`auth/invitations.ts`): 16 characters from the alphabet of the contract, from `randomBytes` without a skew, stores the hash only and returns the code; the time it is good for is a required argument. No command yet (it comes with the staff command); the README says so.
5. **Nothing leaks:** neither code nor hash in a log, an error or a reply. The code never reaches a statement as such, only its hash. One test reads the log of a whole registration.
6. **Locks:** the code's row comes before the account's insert and nothing else takes it; the scan knows it. `(0,0)` and the account keys as today.
7. **Tests** for each sentence above and of the contract; forced orders seen in `pg_locks` for the races, not by luck. All present tests stay unchanged and green (the setting is off there). One deliberate fault for each promise.

CRITICAL (`auth/**`). At most about 380 lines; count BEFORE the last tests; past 420 stop with the cut. No change in `packages/shared`, no app.
Checks: your tests, `auth/**`, migrations, config, logging, the lock scans, typecheck, lint, `check.sh`, `test:e2e` once; the full backend suite once at the end when no other runs (`pgrep -af "maxWorkers=3"`): `npm test -w @yaarian/backend -- --maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`. Deliberate faults with `--fsModuleCache=false` and an own plugin name each.
Commands: files with your write or edit tool; no heredoc, no `node -e` or `python3 -c` for edits, no `sed`, no `awk`, no variable in a redirect, no `rm`/`mv`, tools only from `node_modules/.bin`, never `npx`; short single steps. A code or key that you invent for a test may be stopped by the secret scanner at the commit: mark that very line with `// pragma: allowlist secret`, nothing else. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/<name>` at the root of your folder, cleaned at the end with `agent-scratch-clean` (dry run first); files of others in `data/` stay. No fetch, no install, no container, no pull request. Commit and push every step (ordinary push; commits end with `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`). Nobody pushes to `main`, force-pushes or deletes a branch. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal details.
Text `data/pr-t051-h10-body.md` (what changes for users; tests and faults; results; limits; last line `🤖 Generated with [Claude Code](https://claude.com/claude-code)`). Open cases: collect while reading, then stop once with options and your recommendation.
Finish with: head, lines, each point with its test, results, what you are not sure of.
