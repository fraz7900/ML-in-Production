# S4.4d1 v2: plan for a simpler verdict (no code yet)
**Types.** `Span {from,to}` in computer ms: the moment lies somewhere inside. `Fact {state: PASS|FAIL|UNKNOWN, says, todo}`. One `within(a, b, ms)`: PASS if b.to-a.from <= ms, FAIL if b.from-a.to > ms, else UNKNOWN; `atLeast` is its mirror.
**Times.** Line: phone `t` and `at: Span` (from part 2). Two events of one phone: `t`, order by `n`. Across phones or against a dump: spans only. Call numbers per phone. No delay guessing, no 4.5 s / 1 s / 2 s allowances.
**Join.** A fixed list of facts, made for every phone the proof NEEDS; a missing phone, call, line or dump gives UNKNOWN in that fact. FAIL > UNKNOWN > PASS, once. No fact returns early because of another.

| Rule | Fact | PASS by | FAIL by | else UNKNOWN |
|---|---|---|---|---|
| 0 | records | each phone, not identical; <=3 lines lost per call | - | restart, disorder, `stopped` inside a judged call |
| 0 | two calls | main < block, block connected after main ended | - | one call, any other order |
| 1 | stayed | one `connected`, no `lost` | second connect, `lost` | lines missing or out of order |
| 1 | long enough | later `connected` to first End tap: each >= 298 s, longest >= 300 s | ended short without a tap | tapped early; spans straddle |
| 2 | transport (up, down) | >= 48 known readings, >= 2.5 s apart, all tcp 17881 | one other known | fewer known |
| 3 | bytes (up, down) | every 15 s of talking (phone ms, both ends) holds two known, different counts | equal counts >= 15 s apart | null hides it, a count falls |
| 3 | taps | a good tap in the first and in the last minute (first reading at or after it has energy > 0) | - | none (other taps ignored) |
| 3 | sound | energy grew in the 60 s before the last good tap | bytes grew, energy never did | otherwise |
| 3 | microphone said | every reading while talking `true` | one `false` | a `null`, none |
| 4 | dumps in talking | all certainly inside: on, communication, speaker off; holes <= 5 s | one says off, normal or speaker | unread, hole |
| 5/6 | before the tap | last dump certainly before it, <= 5 s old: recording | - (`mic:false` is rule 3, and also judged in call 2) | anything else |
| 5/6 | who ended | `local` on the one phone that tapped, `remote` on the other | - | two tappers, other word |
| 5/6 | ended in time | `ended` within 5 s of the tap, each phone | later for certain | straddles |
| 5/6 | released | an off dump within 5 s, all later ones to 10 s off, holes <= 2.5 s | a dump on, certainly after 5 s or after an off one | otherwise |
| 5/6 | server | says yes (ended; new call refused) | says no | not heard |
| 7 | off at 10 s | a clear off dump certainly >= `ended`+10 s, within 5 s more | recording there | none, or the next call began |

**Kept:** the line reader, the dump reader, `callOf` (phases, taps, readings), `worst`, server facts, the test world. **Rewritten:** every rule function.
**Order.** 1. Readers, own commit, ~120 lines with tests: actual mode, list end after an empty line, unnamed recorder "not known", 400 before trim, a name twice, out of order vs restart, `c:null` tap, `at: Span`. First read Android 12-16 source: where no "actual mode" line exists, mode is UNKNOWN. 2. Table of cases, red. 3. `Span`/`Fact`/join. 4. Facts, rule by rule.
**Tests, ONE table:** `{ids, what, change(world), expect {rule: verdict}}`: a row for every point 1281-1292, 1120, 1301-1316 (1120, 1291: the text and breakages), plus every case of today's two verdict test files, moved, none dropped; changed expectations listed with their ruling.
Two properties over random worlds: widening any span, or turning any dump answer or reading value into "not known", never turns a non-PASS into PASS, nor UNKNOWN into FAIL. Opus's `model.ts` once as a check, not committed.
**Size.** Verdict files ~290 lines (today 307 + 41), by one sentence per fact that is not PASS and one line for all that is. Table and world ~260.

## Say plainly (needs your ruling)
1. Rules 4, 5 "stays off" and 7 can only be SAMPLED. The sentence must say "in N readings, at most X s apart", not "during the call".
2. Rule 3 with one null: timer jitter of a few ms makes it UNKNOWN. I propose 0.5 s slack on the 15 s for PASS only.
3. Leave out proof A (tone peer) from the verdict: by ear (D-443). It costs a second path (levels without a unit or floor, one tapper, End from the peer unseen). ~40 lines and about a quarter of the cases.
4. The 4.5 s of the design goes: with spans the rule is the plain 5 s. A healthy release near 5 s reads UNKNOWN, honestly.
5. Left out as not worth it: a smallest energy or level threshold before a real phone was seen; `calling`/`ringing` as a two-phone check.
