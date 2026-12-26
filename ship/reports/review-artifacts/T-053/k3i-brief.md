# K3i: the repair of the codes and the lost phone (T-053 K3c2, CRITICAL; after K3h and K3j)

Branch `agent/T-053-k3i-codes-repair` from the head of K3j (in my message). This is the FIRST repair of K3c2 (review: `data/reviews/t053-k3c2-opus-r1.json` in the main checkout `/home/fraz79/projects/paseo-trial-repo`, read only; reproductions `ship/reports/review-artifacts/T-053/k3c2-opus/`). Read `k3c-brief.md` (part K3c2) next to this file, D-498, D-502, D-509, D-547, D-549 in `ship/decisions.md`, `docs/lessons.md` Parts C and D.

**First commit: the reproductions as red tests**, through the real command where the review did it so. Then:

| Id | What must be true |
|---|---|
| 676 (MAJOR) | Closing and making a code are decisions like all others: they go through the same `track()` as in `decisions.ts`, so that the last line of the command is right. Entering one of the two menus sets the state to "nothing decided yet". After Ctrl-C, SIGTERM or a closed terminal no code is made any more; if the account was closed, the last line says: the account is closed, no code was made, and "Somebody lost their phone" with the same handle makes one |
| 677 (MAJOR) | A look-up writes one `list` line (staff member and time, no account, no migration) in the same transaction as the reading, before anything is shown, also when no account has that handle. No line, no answer. The second look right before the closing needs none. (Decided by the orchestrator: the rule of `k3-brief.md`, K3a point 6, holds here too) |
| 678 | An account that is closed already gets the same screen as a living one: framed handle, since when, who closed it (the person or we) and when, "Only go on if you know this person and they asked you themselves", what comes back; and the word `code` in place of `yes` |
| 679 | Before a plain code: "A plain code brings no blocks along. If they had an account before, go back and answer yes." and the word `new`. "y", "Yes", "n", "NO" count as yes and no; anything else asks again |
| 680 | A newer account that is suspended or banned is named as that, not as "living" |
| 681 | Every sentence after an unknown or refused step says the way on; "You can make a linked code again" only where that works |
| 685 | While `INVITATION_REQUIRED` is off, no linked code is made; the screen says why |
| 684 | The look-up goes through a strict shape like every other reading; its handle is `Theirs`, so that the compiler refuses to print it unframed; `read-shape.test.ts` knows it |
| 465 here too | `close`, `code` or `new` typed in a window that is too narrow decides nothing |
| 683, 604 | README: what the command can do now, what to do after an unknown closing, the right name of the column (`after_account_id`) |
| 682, 601, 602, 603 | Tests that notice: all faults of `k3c2-opus/faults.mjs`; the loops at `codes.test.ts` 267, 317, 361 end with an error and not silently (my yes to change these three); the wake-up expected within a few hundred ms, in several rounds or with the timer stopped (together with 662 of K3h); the order by `lock_seq` |

**Proof:** every fault planted ONE BY ONE with vitest's file cache off (`fsModuleCache: false`), proven loaded, taken back; a table: fault, test that turned red, or "not run".
**Size:** about 200 product lines; past 260 stop with a cut.
**Rules, checks and commands:** as in `k3h-brief.md`; test database `yaarian_k3i_test`; also `src/auth/invit*`, `replace*`, `close*`. No older test is changed beyond the three loops without my yes. Trailer `Co-Authored-By: Gemini Helium <noreply@google.com>`. Text `data/pr-t053-k3i-body.md`.
Read-back first (five lines), then wait for "go".
