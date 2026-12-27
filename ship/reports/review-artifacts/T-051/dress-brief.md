# Dress rehearsal of the first outside test, on this computer: fresh Astra (T-051)

You wrote none of it. Read `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, Part D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go and names the exact head.

## Why

Every part of the first outside test has passed its own reviews. Nobody has yet done what will happen in reality: start the BUILT server with exactly the settings the README prints "For the first outside test", on a NEW empty database, and let a few people use it, with the staff command beside it. Find what fails only when the parts stand together, or when somebody follows the README to the letter.

The test: by invitation only, friends and chat, a bio, a friend request with a ready-made question. **No calls, no practice calls, no payments.**

## What you look at

Branch `docs/readme-erasing-on`: `main` as of today plus three changed lines in `projects/yaarian/services/backend/README.md` (`git diff origin/main...<head>`). Two results are wanted:

1. A review of those three lines: is each one true? `ERASING=chats` now stands in the sample block; `erase_failed` also stands for a line that could not be advanced.
2. The rehearsal below. Its findings are about the product and the README as a whole.

## The rehearsal

Follow the README word for word, as an operator who knows nothing else: build, migrate, settings, start (`node`, not `tsx`), invitation codes, staff command, `erase check`. Whenever you have to know something the README does not say, or it says something that does not work, write it down: that is a finding.

Then, over real HTTP and the real WebSocket against the running server, with four people A, B, C, D:

1. Registration: without a code, with a wrong code, a used one, a good one. The same phone again.
2. Profile with a bio (also one with a link, an address, a phone number: refused); discovery; a friend request with the ready-made question; accept, decline; chat both ways, events over the WebSocket, resync over REST after a lost connection.
3. Calls and practice calls: every route refuses, nothing in any reply suggests that a call is possible.
4. Block, and report a message and a profile; then the staff command in a real terminal (`script` or a pty): read the report, decide, suspend, lift, ban, empty a bio. What does the person concerned see at once, on an open WebSocket too?
5. A deletes the account: what B sees, what staff sees, a new registration on the same phone.
6. Erasing: age the ended chat by SQL in your own database (never the clock of the machine), let the running server erase it, `erase check` before and after.
7. Stop the server with SIGTERM while people are connected, start it again on the same database: does everybody go on without registering again?
8. Read everything the server has printed, start to end: no name, handle, bio, text, token, code, IP; no unexplained warning or error in a healthy run.

Steps that existing tests already prove in detail need only one pass here. Spend your time where two parts meet. If your 5-hour window comes near 80 percent, stop, write what you have, and say what was not done.

## Known, not to be reported

- The server listens on 127.0.0.1 only; hosting, domain, e-mail sign-in, the tester page and store matters are planned elsewhere. LiveKit's address is `.invalid` on purpose.
- `ERASING=all` is not built; other account contents are erased by hand until part 2.
- Push needs keys that do not exist here.
- Pull request #216 (staff menu wording) and #215 (tests) are not in this head yet.
- Open MINORs in the ledger, among them F-T-051-600, F-T-053-720 to 724, 751, 764 to 766, 768.

## Limits and result

First step after the "go": `git switch --detach` to the full head, then `git rev-parse HEAD`. Only your own worktree; scratch `data/dress/`, made in a command of its own before the first log goes there. Own database `yaarian_dress_test` on 127.0.0.1:5432 (create it, drop it at the end by its full name), Redis `redis://127.0.0.1:6379/9` (if the server does not take a database number, say so and ask), a port of your own above 20000. The containers are running: start or stop none. Never touch the rows or keys of another database. End only processes of your own, by their process id. Secrets in the settings are random ones that you make up; the env file stays in your scratch.

Untracked files that you find are not yours: leave them. No `npx`, `sed -i`, heredoc, `rm`, `mv`, no variable in a redirect, no `git checkout` of files, no installs, containers, commits, pushes or subagents. If `node_modules` does not fit the lockfile, stop and say so. A dcg block: stop and report code and command (own scratch edits with the edit tool: D-583). Asking for escalated permission is the normal way out of your own sandbox (database, Redis and local ports need it); put scripts into your scratch and ask to run whole scripts, few and larger.

Result in your scratch, format of `docs/review-protocol.md`: `t051.json` with new ids `F-T-051-701` to `F-T-051-730` (severity, class, cause tag, reproduction, `decision` null). A fault of the product that was there before the three README lines has class `pre-existing`: report it with its true severity all the same, because it can decide whether the test may start. `REPLAY.md` with the commands in order, so that the rehearsal can be repeated on a rented server later. Then the verdict on the three README lines at the head (PASS or FAIL), and separately one plain sentence: could four outsiders use this server for a week, and if not, what stands in the way? Say what you did not run. Leave the scratch until the orchestrator has copied it.
