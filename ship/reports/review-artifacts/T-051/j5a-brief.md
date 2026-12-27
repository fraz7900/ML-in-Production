# J5a: the server and the erasing job in one tree (T-051, T-052), a joining, nothing new

**Part of:** the first small outside test (`docs/project-map.md`). Two finished branches, each with an Opus and an Astra PASS, are put together. After it: the independent test F7 on the joined tree, then the staff command and the app come in.
**Heads:** server `e13b55f13e7c6f463c14c1dc8ea54c8fbceec7b0` (cleaning, lock checker, practice groundwork, contract); erasing job `b5934c493ae7d73b30f855bf5b09ca47450214b9`.
**Branch:** `agent/T-051-j5a-server-erase` from the server head, then `git merge --no-ff b5934c49...` (a merge commit is right here; the merge of a named commit that is already in this repository is not a fetch).

**Three files conflict; both sides stay in each:**
| File | What must be true |
|---|---|
| `services/backend/src/app.ts` | Both start and both stop: the small cleaning and the erase loop. Same place in the start, both only with `maintenance`. In the stop both are closed before the pool they use is ended; one that fails to close must not keep the other from closing (keep the form each side has, do not invent a new one). |
| `services/backend/src/logging.ts` | Every notice code of both sides is allowed, each once, with its comment. Compare the list with every `warnNotice(` and every `warn` of both sides: no code that is sent may be missing, none may be there that nobody sends unless it was so before. |
| `services/backend/README.md` | One text that is true for the joined tree. The erasing side still says that `sign_in_hash` waits "until F4 lands": F4 is in the server side, so that is no longer true. Nothing else is rewritten. |

**Then look for what git cannot see:** a file only one side has and the other side's rules cover. At least: the lock scan (`src/lock`) over `src/safety/erase/**`; the list of migrations and the tests that count them; `test-fixtures`; tests that count connections of the maintenance pool or its size, now that two jobs use it; tests that say "the whole log is empty". If one is red: say which rule meets which file, and repair it only when it is the joining itself (a list, a count). A red test that shows a real contradiction between the two sides: stop and tell me, with your proposal in two lines.
**Do not touch:** the behaviour of either side, `packages/shared/**`, any assertion of an older test except a list or a count that the joining makes longer (name each one).

**Proof**
1. A test `src/j5a-together.test.ts`: the real app with maintenance on, `ERASING=chats`: both jobs run on one maintenance pool, a due chat goes and an expired invitation code goes; the server closes in time and leaves no connection; with the database away both say their own word and both go on afterwards.
2. Faults, one by one, `fsModuleCache: false`, proven loaded: one job not started; one not closed; one code missing in the list.
3. The whole server suite on a CLEAN copy without `services/backend/dist` (four shards with four own databases, one worker each), typecheck, lint, `npm run build` of the server, and `bash scripts/check.sh` at the root if it runs without the network.

**Rules:** own databases `yaarian_j5a_{a,b,c,d}_test` on 127.0.0.1, dropped by their full names; scratch `data/j5a/`. No heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block: stop, report code and command (except D-162/D-583 edits). No install, fetch, container, pull request, push to `main`, force-push; no subagents. Commit with `Co-Authored-By: Codex <noreply@openai.com>`, push only your own branch by name.
**Leave `data/j5a/` in place at the end;** I copy it first.
**First answer (five lines) and stop:** the goal; the larger feature; what you must not touch; what depends on it; what you do not know.
