# T-033 S3f: one report at a time (D-466, 11a): review

Yaarian is a friends-first calling app. A person can report and block somebody on a chat, a profile and a call. A report that FAILED could vanish without a word when several were on their way at once (F-T-033-841, 842; earlier 642, 723, 783, 821). **The user decided: one report at a time; while one is on its way, "Send report" is grey and says "Sending…", at most 30 seconds.** A safety function: a person must be able to trust that a failed report is told.

- **Object: `ea0f8c39..7f0ca301`** (branch `agent/T-033-s3f-two-lines`), +314 -202; app code +70 -67, the rest tests and a document. The size is accepted.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-033/s3f-one-report-brief.md` (what was asked), `pr-t033-s3f-body.md` beside it (what was done; each changed older test is named); D-457, D-463, D-466 in `ship/decisions.md`; `data/reviews/t033-s3f-astra-r3.json`, `t033-s3f-opus-r4.json`; tests in `s3f-astra-r3/`, `s3f-astra-r2/`, `s3f-opus-r3/`, `s3f-opus-r4/`.
- **Settled, not findings:** one report at a time and the word "Sending…"; 724 known; 725 (a failed block on a call is not always spoken) open until calls are switched on; the box shows the newest failed one "and 1 more".

## Judge
1. **Can a failed report still vanish, or can a report that did not arrive ever look as if it had?** Your own orders: failure, then another reason, then Back; two failures and a retry; the answer after 30 s while the next report is on its way; the same report twice; two people; chat, profile, call and box mixed; the app in the background; sign-out and sign-in again on the same phone; the app closed and opened (what is lost then, and does the text say so?).
2. **Can the button stay grey for ever,** or free itself too early: an answer that never comes, an error inside the request, a screen that goes away, a session that ends?
3. **A Block is never held up by a report and never holds one up;** the box's Block retry too. Blocking somebody whose report is on its way.
4. 841, 842, 821, 783, 723, 642, 721, 722, 781, 782, 801, 802: each with its status; which can no longer be made?
5. **Older tests that were changed or removed** (`t033-s3e-safety-notice`, `-s3f-two-lines`, `-s3f-front`): has a protection been lost? The box now sends or closes only what is shown, not all of a person's reports at once: right for the person?
6. Screen reader: busy and disabled are told, focus is not lost, the result is spoken once, nothing false.
7. A few deliberate faults: do the tests notice?

New findings with the IDs from your prompt.

## Rules
As in `s3f-r4-review-brief.md` beside this file (section "Rules", word by word), and: the folder `t-039-s4-3-computer` is also never touched.
