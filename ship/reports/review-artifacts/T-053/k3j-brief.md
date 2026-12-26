# K3j: staff see and empty a bio, the repair (T-055 b2, CRITICAL; after K3h, before K3i)

Branch `agent/T-053-k3j-bio-repair` from the head of K3h (in my message). This is the FIRST repair of T-055 b2. Reviews, in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only): `data/reviews/t055-b2-astra-r1.json`, `t055-b2-opus-r1.json`; 550 in `t053-k3g-astra-r2.json`. Reproductions: `ship/reports/review-artifacts/T-055/k3r2s/` (`b.probe.test.ts`, `width.mjs`, the logs) and the folder named in the findings of Opus. Read D-536, D-544, D-549 in `ship/decisions.md`, `docs/lessons.md` Parts C and D.

**First commit: the reproductions as red tests**, through the real command. Then:

| Id | What must be true |
|---|---|
| 181 (MAJOR) | After a person deleted their account, only the copy kept with the report is shown. Status, erasure and present bio come from ONE statement, not from a second reading (`staff/report.ts`). Before the question repeats the bio, the same is read again: deleted meanwhile, or another text: nothing is asked, the screen says what changed |
| 182 (MAJOR), 172 | The decision is bound to the account whose bio was ON THE SCREEN: its id goes along with the text, and under the lock another account of the same phone is refused ("It changed meanwhile"), also when its text is the same. A newer account that was itself shown and named can be emptied. The question names exactly the account that is emptied |
| 183 (MAJOR) | In a window too narrow for the frame, `e` is not offered and no confirmation prints a handle or a bio; also when the window becomes narrow in between (use what K3h built for 465, no second way) |
| 171 | A person who is deleted or suspended is named as that, not as "has other text" |
| 550 | A new "empty bio" question starts with "nothing decided yet"; the last decision's words never stand for it |
| 184, 173, 82 | Tests that notice: the raw bio in the question (look at the lines between `e` and the typed word, apart from the report's screen), the four faults of 173, the five of 82 (`bio-opener.test.ts`) |

**Proof:** every fault planted ONE BY ONE with vitest's file cache off (`fsModuleCache: false`), proven loaded, taken back; a table: fault, test that turned red, or "not run".
**Size:** about 120 product lines; past 180 stop with a cut. No migration, no contract change, no new sentence for the app.
**Rules, checks and commands:** as in `k3h-brief.md`; test database `yaarian_k3j_test`; also `src/bio-opener.test.ts`. No older test is changed without my yes. Trailer `Co-Authored-By: Gemini Helium <noreply@google.com>`. Text `data/pr-t053-k3j-body.md`.
Read-back first (five lines), then wait for "go".
