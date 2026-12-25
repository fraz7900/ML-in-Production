# T-053 K3a3: what staff read is true (F-T-053-321 to 328, 336 to 342)

The review: K3a PASS, K3a2 FAIL with two MAJOR (`data/reviews/t053-k3a-opus-r1.json`, `t053-k3a2-opus-r1.json` in the main checkout, each finding with its repair; probes and `kit.ts` in `ship/reports/review-artifacts/T-053/k3a-opus-r1/`). A reader decides about people by these words, so this comes BEFORE any screen.

**Branch:** `agent/T-053-k3a3-true-words` from `3e2a2b42`. The first commit: the two MAJOR and the findings that a test can hold, red.

1. **336 (MAJOR):** never an account id in place of a handle. A person's handle is that of the living account of their line; if the line has none, a fixed value that says "no longer has an account" (the command puts it into words). For the reported person, the reporter, the lists and "in force now".
2. **337 (MAJOR):** "deleted by the person" is asked for the account whose status is shown, over the line; one report and "in force now" can never say different things about one person: one function for both, and a test that compares them over random histories (reported, registered again, suspended, deleted, lifted, in every order that the routes allow).
3. **338:** other reports about the person: how many, by how many OTHER people than this reporter, how many by this reporter, how many closed as `no_breach` or `false_report`; the name says "other", not "earlier".
4. **339:** the friendship with its beginning and end; the one with the living account first. **340:** a missing call row is "not stored", the report opens. **342:** a no is written only for a report that exists and raises the question.
5. **321:** a flood line says how many of it are unopened and whether any is preserved. **326:** choose the ten, then count; the last page with 800 barred people answers within half a second. **327:** the number about the reader comes with the time until when the longest of them is kept. **328:** "not known" when no report is left.
6. **324:** the reader's account must have a living account in its line, else the command refuses to start with its own word; so a reader who registers anew has to give the new id.
7. **325:** texts from people (words, message, handles, notes) carry a type that only `framed` takes, so that the compiler refuses to print them raw.
8. **My change to "known":** a block AGAINST the reader does not raise the question any more, because the question would tell the reader that one of the two has blocked them. Known are: friends now or earlier, and people whom the reader has blocked.
9. **322, 323, 341:** the missing tests, each red with the reviewer's fault; the marker test gives people real line ids and looks for them.

About 350 lines with tests; count before the last ones; past 420 cut (points 1 to 4 and 8 first). Checks, commands and the way to finish as in `k3-brief.md`; the full suite once at the end in your own database. Text `data/pr-t053-k3a3-body.md`.
