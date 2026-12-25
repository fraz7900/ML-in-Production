# Astra review A7a (app): "please update", invitation code, the points of signing out

Read `astra-common.md` beside this file first. No database needed. Scratch: `data/astra-a7a/`. Own cache folder for every jest run with a planted fault, with proof that it has loaded.

Yaarian is a friends-first calling app. The first app that leaves the house must understand two answers of the server that it cannot be taught later: "this app is too old" and "a code is needed".

| Slice | Diff | New ids | Result file |
|---|---|---|---|
| T-051 H12b please update | d913d17f..89bfbe1a (with the plain merge of a1255c39) | F-T-051-236 to 245 | `data/t051-h12b-astra-r1.json` |
| T-051 H11 invitation code | 89bfbe1a..ac9dcc2f | F-T-051-246 to 255 | `data/t051-h11-astra-r1.json` |
| T-048 S5c points | ac9dcc2f..ec8b5a58 | F-T-048-456 to 465 | `data/t048-s5c-astra-r1.json` |
| T-051 H11b points | ec8b5a58..b4df189f (with the plain merge of 67f35029) | F-T-051-256 to 265 | `data/t051-h11b-astra-r1.json` |

**Decisions:** D-496, D-501. **Contract:** `packages/shared/src/access.ts` at `f6128ce2`. **Briefs:** `T-051/h11-h12b-brief.md`, `h11b-brief.md`; `T-048/s5c-brief.md`. **Opus results:** `t051-h12b-opus-r1`, `t051-h11-opus-r1`, `t048-s5c-opus-r2`, `t051-h11b-opus-r2`. **Known since today, being repaired** (do not report again): the findings of group A6 (`data/reviews/t053-s2a-astra-r1.json`, `t048-s5a1-`, `t048-s5a4-`, `t048-s5b-astra-r1.json`). Probes with a real React: `T-048/astra-a6/`, `T-051/h11b-opus-r2/`.

**Questions**
1. Imagine this app two years old on a phone, against a server that has gone on: which answers, headers, words, fields or missing routes would leave a person stuck, misled or unable to protect themselves? What would you wish today that the first build could already understand?
2. The version header: every request, also those of a session that is ending, of the box of reports, of the registration; what does a proxy or a cache in between do with it?
3. "Please update": every way in which it comes, goes, is lifted and comes back; a call or an open form beneath; a server that says it to some requests and not to others.
4. The code: every way through a registration with a code, the question about an old account, a taken handle, a lost reply, an app that is closed in between. Where can the code be read afterwards (memory, autofill, screenshots in the task switcher, the clipboard, a crash report)?
5. The Android back button and the covers: a screen on which back now does something unexpected?
6. All words on these screens: true and understandable for somebody whose English is weak?
