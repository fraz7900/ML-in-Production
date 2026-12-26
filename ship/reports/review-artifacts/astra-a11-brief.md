# Astra review A11 (app): back in the app, the check, and the new look

Read `astra-common.md` beside this file first, with one change: try things at **`5bc63404`** (`git switch --detach 5bc63404`, `npm run build:shared` in `projects/yaarian`), the joined app that holds all slices below. Scratch: `data/astra-a11/`. App only: no database, no probes that kill connections or processes (D-518). The computer is short of memory: at most 3 test workers, one run at a time.

| Slice | Diff | New ids | Result file |
|---|---|---|---|
| T-052 A7h back in the app, the search | 33f847da..3c08c712 | F-T-052-446 to 450 | `data/t052-a7h-astra-r1.json` |
| T-052 A7h2 the walk (tests) | 3c08c712..be1b36c7 | F-T-052-451 to 453 | `data/t052-a7h2-astra-r1.json` |
| T-048 A7i the check and the connection | 33f847da..c3ab5a87, joined in 60b801db | F-T-048-616 to 625 | `data/t048-a7i-astra-r1.json` |
| T-054 L1, L1b, L1c theme and parts | 33f847da..38f473bd | F-T-054-51 to 58 | `data/t054-l1-astra-r1.json` |
| T-054 L2 screens around the app | 38f473bd..62d0a77e | F-T-054-59 to 64 | `data/t054-l2-astra-r1.json` |
| T-054 joining | 62d0a77e..a60b6931 | F-T-054-65 to 70 | `data/t054-join-astra-r1.json` |

**Read:** D-528, D-529, D-533, D-534, D-538 in `ship/decisions.md`; `tasks/T-054.md`; the briefs `T-052/a7h-brief.md`, `T-048/a7i-brief.md`, `T-054/l1-l3-brief.md`, `l2-brief.md`; the Opus results `data/reviews/t052-a7h-opus-r1.json`, `t052-a7h2-`, `t048-a7i-`, `t054-l1-`, `t054-l2-`, `t054-join-opus-r1.json` with their probes `T-048/a7hij-opus-r1/`, `T-054/opus-r1/` (READMEs there); `projects/yaarian/docs/client-sync.md`.
**Known and being repaired now (T-048 A7k, T-054 L4): do not report again**, but say if you hold one for more, with the reproduction: F-T-048-561 to 566, 576 to 580, F-T-052-391, F-T-054-1 to 4, 16, 17, 33 to 44. The people screens (L3) and "Report message" (A7j) failed and are not part of this group; the bio and the question (T-055) have their own review.

**Questions**
1. The rule for the check as it stands after A7i: write it down in your own words from the code, then compare it with `client-sync.md` and D-528. Where do the three differ?
2. A person with a bad network for a day (train, lift, Wi-Fi that asks for a login page, a phone that sleeps in between): what do they miss, what is said that is not true, what does it cost the battery and the server?
3. The new look for people who see, hear or tap differently: what did contrast numbers and touch heights not catch?
4. Dark and light: is there a state in which words cannot be read, for a moment or for good?
5. The joining: which promise of one line did the other line's author not know?

Points of another task than the file's go into its summary with their status, not into its list. Write each file as soon as its slice is done; if your 5-hour window comes near its end, stop after the slice you are in and say which are left.
