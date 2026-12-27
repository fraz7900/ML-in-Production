# F8b: the one repair round for the report form (T-048), app only

You built F8. Astra gave FAIL (830, 831 MAJOR), Opus PASS (835 to 838 MINOR; 835 = 830, 836 = 831). This is the one full repair round. Same folder, same branch `agent/T-048-f8-report-words`, from `315100869609db2542666a1fd5025c4fae72f6db`.

Findings with their full text: `/home/fraz79/projects/paseo-trial-repo/data/reviews/t048-f8-astra.json` and `t048-f8-opus.json`.
Reproductions, in `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-048/`: `f8-s/F-T-048-830.test.ts`, `f8-s/F-T-048-831.test.ts`, `f8-s/REPLAY.md`; `f8-o/w.test.ts`, `f8-o/x.test.ts`, `f8-o/world.ts`, `f8-o/hand.ts`, `f8-o/faults.js`. Read them, change nothing there.

A part of this came from my own simplification ("no draft noted: forget nothing"). It was wrong for a success.

## What must be true afterwards

| Point | After |
|---|---|
| 830 = 835 | A real success (204) clears equal words in the sending form also when "Close" or an earlier 204 has already removed the entry in `submittedDrafts`. No second equal report can be sent. |
| 831 = 836 | A form that sent inherited words does not show them again when another form has put down equal words meanwhile. The other form keeps its own words. |
| 837 | `failed()` writes nothing after the outbox is closed (sign-out): one early return. |
| 838 | Tests that notice the three faults: inherited draft not noted (I1), a call's report always passed as unseen, so thanked twice (X1), the late snapshot without the words that were sent (L4). No product change for this. |

## The rule for `forgetDraftOf(request, sent)` in `safetyOutbox.ts`

**The sending form's own entry (`scopedDrafts` under `draftKeyOf`):**
- On a success, by content: an entry with equal words (trimmed) becomes `{ words: "" }`. If there is no entry and the person's fallback has equal words, an empty entry is put there, so the form does not inherit them again.
- On "Close" (`sent` false), only by identity with the submitted draft, as now.

**The person's fallback (`drafts`):** deleted only by identity: it is the submitted draft, or, on a success, the object that stood in the sending form's own entry and was just cleared. Never by equal text. The guard of test 579 (another message's form is open) stays as it is. That guard protects only the fallback, not the empty entry.

A success with no entry in `submittedDrafts` must not return early. Changed words always stay. No change in `api/client.ts`. If this rule contradicts a reproduction or an older test, stop and tell me; do not bend either.

## Order of work

1. First commit: 830 and 831 as red tests (the reproductions may move into `__tests__` with only their imports adapted), the short orders R1 to R4b from `w.test.ts` that are not covered by them, and S1 for 837. Show each red with its assertion. R4a ("Close" with a space added, no 204) stays as it is: "Close" is no receipt.
2. The repair, small. Then I1, X1 and L4 for 838: green at once, red with their fault.
3. Planted faults one by one, jest's cache off, each proven loaded by a mark, with a table. At least: the early return put back; no empty entry for the inheriting form; fallback deleted by equal text; "Close" by content; the guard of 579 removed; the early return of `failed()` removed; the three of 838; and the faults of F8 once more.
4. No older test is changed or weakened, also none of F8's 13.
5. Then bring F9 in: `git merge --no-ff 031918e83f76e9ace10439eedff4b9bf8e3a4dfd` (the commit is already in this repository, no fetch). It touches other files, so no conflict is expected; if there is one, stop. F8 and F9 become one pull request.
6. On the joined head: typecheck, lint, the new files, `f9ProfileLines`, and the near suites (outbox, report panel, call screens). Not the whole app run, that is mine. At most four workers.

Keep the repair with its tests under about 350 changed lines.

## Limits

As in `f8-brief.md`, all of them. Scratch `data/f8b/`, made in a command of its own first. Commit with the trailer `Co-Authored-By: Codex <noreply@openai.com>`. Push only your own branch by name, once, when the joined head is ready (or as the 30-minute save).

**Answer in few lines:** the full joined head and the full head of the repair before the merge, what changed in which file, red then green, the fault table, what was not run. Update `data/f8b/pr-body.md` so that it covers F8, F8b and F9 (F9's text: `ship/reports/review-artifacts/T-054/f9-build/` in the main checkout). Leave the scratch. Skip `shipctl report`.

No new five-line read-back is needed; start at once. If something here is unclear, ask first.
