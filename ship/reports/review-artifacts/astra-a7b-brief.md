# Astra review A7b (app): deleting the account, and small points

Read `astra-common.md` beside this file first. No database needed. Scratch: `data/astra-a7b/`. Own cache folder for every jest run with a planted fault, with proof that it has loaded.

Yaarian is a friends-first calling app. A person can delete the account in the app. It cannot be undone: nobody may do it by accident, and the app never says something about it that it does not know.

| Slice | Diff | New ids | Result file |
|---|---|---|---|
| T-052 E9a with E9c's repairs of it | b4df189f..4f15c73c (known FAIL of Opus, repaired in 7b1f33c0..da8182d6: judge E9a by what stands at `1c13d761`) | F-T-052-251 to 260 | `data/t052-e9a-astra-r1.json` |
| T-052 E9b1 screen | 4f15c73c..bf04e758 | F-T-052-261 to 265 | `data/t052-e9b1-astra-r1.json` |
| T-052 E9b2 entrances | bf04e758..2e6856b9 | F-T-052-266 to 270 | `data/t052-e9b2-astra-r1.json` |
| T-053 S2b small points | 2e6856b9..7b1f33c0 | F-T-053-441 to 450 | `data/t053-s2b-astra-r1.json` |
| T-052 E9c a lost answer | 7b1f33c0..da8182d6 | F-T-052-271 to 280 | `data/t052-e9c-astra-r1.json` |
| T-052 E9d last points | da8182d6..1c13d761 | F-T-052-281 to 290 | `data/t052-e9d-astra-r1.json` |

**Decisions:** D-505, D-506, D-509, D-510. **Contract:** `packages/shared/src/deletion.ts` at `f6128ce2`. **Briefs:** `T-052/e9-brief.md`, `e9c-brief.md`, `e9d-brief.md`. **Opus results:** `t052-e9a-opus-r1`, `t052-e9b1-`, `t052-e9b2-opus-r1`, `t053-s2b-opus-r1`, `t052-e9c-opus-r2`, `t052-e9d-opus-r3`. **Known since today, being repaired** (do not report again): the findings of the groups A6 and A7a (`t053-s2a-astra-r1`, `t048-s5a4-astra-r1`, `t051-h12b-`, `t051-h11-astra-r1` and the MINOR beside them). Probes with a real React: `T-052/e9d-opus-r3/`, `T-051/astra-a7a/`, `T-048/astra-a6/`.

**Questions**
1. A deletion that nobody wanted: the reviews tried 39,000 random orders of taps and answers. What did their model leave out (another person holds the phone, a screen reader's double activation, a switch control, an old notification, two copies of the app's screen, a debug build)?
2. Everything the app says about a deletion: true for a person with one phone, with two, suspended, banned, with an open report, with a friend who is offline for a week? What does the person still believe that is wrong when they put the phone away?
3. The held 401, the second question, the 30 seconds: draw the states and arrows from the code at `f6128ce2`; is there a state without a way out, or an arrow that no test walks?
4. After the deletion, on the same phone: a new account, a push for the old one, the box of reports, the invitation code, the phone's backup that brings the old saved sign-in back.
5. S2b: the call on the waiting screen, the contact address, the errors of the registration: anything that only shows on a small screen or with the largest type?
