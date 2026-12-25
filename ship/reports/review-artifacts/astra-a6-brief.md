# Astra review A6 (app): suspended, signing out, one phone with one account

Read `astra-common.md` beside this file first. No database needed. Scratch: `data/astra-a6/`. Own cache folder for every jest run with a planted fault, with proof that it has loaded.

Yaarian is a friends-first calling app. There is no way back into an account yet, so the app must never lose one by accident; a suspended person keeps the sign-in and sees one screen; a phone that already has an account is asked before that account is closed.

| Slice | Diff | New ids | Result file |
|---|---|---|---|
| T-053 S2a (and the points of S9d) | 4a1b85cc..d1e6e04d | F-T-053-351 to 360 | `data/t053-s2a-astra-r1.json` |
| T-053 S2a2 with its fix S2a3 | d1e6e04d..54abbd56 | F-T-053-361 to 370 | `data/t053-s2a3-astra-r1.json` |
| T-048 S5a1 words, year | 54abbd56..c78c47bc | F-T-048-421 to 425 | `data/t048-s5a1-astra-r1.json` |
| T-048 S5a2 the question | c78c47bc..fd9d62b3 | F-T-048-426 to 435 | `data/t048-s5a2-astra-r1.json` |
| T-048 S5a3 closing by itself | fd9d62b3..b319dcf2 | F-T-048-436 to 440 | `data/t048-s5a3-astra-r1.json` |
| T-048 S5a4 socket and renewal | b319dcf2..70485735 | F-T-048-441 to 445 | `data/t048-s5a4-astra-r1.json` |
| T-048 S5b one phone | 70485735..d913d17f | F-T-048-446 to 455 | `data/t048-s5b-astra-r1.json` |

**Decisions:** D-341 to D-351, D-491, D-497. **Briefs:** `T-053/s2a-brief.md`, `s2a-fix-brief.md`; `T-048/s5-brief.md`, `design.md` sections 2, 3.1, 6. **Opus results:** `t053-s2a-opus-r1`, `t053-s2a2-opus-r1`, `t053-s2a3-opus-r2`; `t048-s5a1-opus-r1` to `s5a4`, `t048-s5b-opus-r1`. Probes with a real React: `T-048/s5-opus-r1/`, `T-051/h11b-opus-r2/`.

**Questions**
1. Name every way in which a person's saved sign-in is erased or replaced at `f6128ce2`, by code path. Is any of them possible without the person's clear act or our own server's clear word? Think of storage that fails halfway, two copies of the app's screen, an old version of the saved data, a clock that is wrong by years, a server that answers nonsense.
2. The suspended person: is there any state in which the app shows, sounds or sends something of the closed session, or in which a lift is never noticed, or a suspension shown to somebody who is not suspended?
3. The question on a phone with an account: can the person be led to close the wrong account, or be stuck between two answers (server and app disagree about "used", the reply is lost twice, the handle is taken after the yes)?
4. All words on these screens at `f6128ce2`: true for every person who can see them? Understandable for somebody whose English is weak?
5. The renewal logic (a year, three failed connections, the hourly hold): a server that is down for a day and comes back with everybody at once.
